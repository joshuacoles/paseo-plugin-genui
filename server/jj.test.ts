import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAX_PULL_REQUEST_REF, parseChangesTarget, parsePullRequestRef, parseRev, pullRequestRefLabel } from "../shared/core/project";
import { layoutGraph } from "../shared/core/jj-graph";
import { jjWorkspaceRoot, parseGitDiff, parseLog } from "./jj";
import { readProjectChanges, readProjectCommits, readProjectPullRequest } from "./project";

const hasJj = (() => {
  try {
    execFileSync("jj", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

const dirs: string[] = [];
let savedConfig: string | undefined;
beforeAll(() => {
  // jj reads the user's config; tests get their own so names and settings don't leak in.
  const configDir = mkdtempSync(join(tmpdir(), "genui-jjcfg-"));
  dirs.push(configDir);
  const config = join(configDir, "config.toml");
  writeFileSync(config, '[user]\nname = "T"\nemail = "t@t"\n');
  savedConfig = process.env.JJ_CONFIG;
  process.env.JJ_CONFIG = config;
});
afterAll(() => {
  if (savedConfig === undefined) delete process.env.JJ_CONFIG;
  else process.env.JJ_CONFIG = savedConfig;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdio: "pipe" }).toString();
const jj = (cwd: string, ...args: string[]) => execFileSync("jj", ["--no-pager", "--color=never", ...args], { cwd, stdio: "pipe" }).toString();

let agents = 0;
function paseoAt(cwd: string) {
  const paseo = {
    agents: { ref: () => ({ current: () => ({ cwd }), refresh: async () => null }) },
  } as unknown as Parameters<typeof readProjectChanges>[0];
  return { paseo, agentId: `agent-jj-${Date.now()}-${agents++}` };
}

/** A colocated jj repo whose trunk is main@origin, a described change `one` adding f1, and f2 in the working copy. */
function jjRepo(): string {
  const base = mkdtempSync(join(tmpdir(), "genui-jj-"));
  dirs.push(base);
  const remote = join(base, "remote.git");
  const dir = join(base, "repo");
  execFileSync("git", ["init", "-q", "--bare", remote]);
  execFileSync("git", ["init", "-q", "-b", "main", dir]);
  writeFileSync(join(dir, "root"), "root\n");
  git(dir, "add", "root");
  git(dir, "commit", "-q", "-m", "root");
  git(dir, "remote", "add", "origin", remote);
  git(dir, "push", "-q", "origin", "main");
  jj(dir, "git", "init", "--colocate");
  writeFileSync(join(dir, "f1"), "one\n");
  jj(dir, "commit", "-m", "one");
  writeFileSync(join(dir, "f2"), "two\n");
  return dir;
}

// Each test builds real jj and git repos: dozens of process spawns, slow under a parallel suite.
describe.skipIf(!hasJj)("jj workspaces", { timeout: 30_000 }, () => {
  it("knows a jj workspace from a plain git worktree inside one", async () => {
    const dir = jjRepo();
    expect(await jjWorkspaceRoot(dir)).not.toBeNull();
    const worktree = join(dir, "..", "plain-wt");
    git(dir, "worktree", "add", "-q", "--detach", worktree);
    expect(await jjWorkspaceRoot(worktree)).toBeNull();
  });

  it("shows the work since trunk, the working copy included, by default", async () => {
    const dir = jjRepo();
    const { paseo, agentId } = paseoAt(dir);
    const changes = await readProjectChanges(paseo, agentId, null, null);
    if (!changes.ok) throw new Error(changes.message);
    expect(changes.files.map((f) => [f.path, f.kind, f.additions])).toEqual([
      ["f1", "added", 1],
      ["f2", "added", 1],
    ]);
    expect(changes.scope).toMatchObject({ kind: "branch", base: "main@origin", vcs: "jj" });
  });

  it("shows the working-copy change @ for 'uncommitted'", async () => {
    const dir = jjRepo();
    const { paseo, agentId } = paseoAt(dir);
    const changes = await readProjectChanges(paseo, agentId, "uncommitted", null);
    if (!changes.ok) throw new Error(changes.message);
    expect(changes.files.map((f) => f.path)).toEqual(["f2"]);
    expect(changes.scope.kind).toBe("working-copy");
  });

  it("reads a revset target", async () => {
    const dir = jjRepo();
    const { paseo, agentId } = paseoAt(dir);
    const changes = await readProjectChanges(paseo, agentId, "@-", null);
    if (!changes.ok) throw new Error(changes.message);
    expect(changes.files.map((f) => f.path)).toEqual(["f1"]);
    expect(changes.scope).toMatchObject({ kind: "rev", rev: "@-", vcs: "jj" });
    expect(changes.scope.kind === "rev" && changes.scope.description).toMatch(/ one$/);
  });

  it("reads the working copy from disk without recording it", async () => {
    const dir = jjRepo();
    const ops = () => jj(dir, "--ignore-working-copy", "op", "log", "--no-graph", "-T", '"x"').length;
    const before = ops();
    // Edits jj hasn't recorded: f1 changed, f2 (from jjRepo) and f4 new.
    writeFileSync(join(dir, "f1"), "one\nmore\n");
    writeFileSync(join(dir, "f4"), "four\n");
    const { paseo, agentId } = paseoAt(dir);
    const wc = await readProjectChanges(paseo, agentId, "uncommitted", null);
    if (!wc.ok) throw new Error(wc.message);
    expect(wc.files.map((f) => [f.path, f.kind, f.additions, f.untracked])).toEqual([
      ["f1", "modified", 1, false],
      ["f2", "added", 1, false],
      ["f4", "added", 1, false],
    ]);
    const branch = await readProjectChanges(paseo, agentId, null, null);
    expect(branch.ok && branch.files.map((f) => [f.path, f.kind])).toEqual([
      ["f1", "added"],
      ["f2", "added"],
      ["f4", "added"],
    ]);
    // A change other than @ is jj's recorded diff.
    const parent = await readProjectChanges(paseo, agentId, "@-", null);
    expect(parent.ok && parent.files.map((f) => f.path)).toEqual(["f1"]);
    await readProjectCommits(paseo, agentId, null, true);
    expect(ops()).toBe(before);
  });

  it("marks @ when the disk differs from jj's record of it", async () => {
    const dir = jjRepo();
    writeFileSync(join(dir, ".gitignore"), "ignored/\n");
    jj(dir, "status");
    const wcOf = async () => {
      const { paseo, agentId } = paseoAt(dir);
      const commits = await readProjectCommits(paseo, agentId);
      if (!commits.ok) throw new Error(commits.message);
      return commits.commits.find((c) => c.workingCopy)!;
    };
    // Just recorded: nothing unrecorded, and an ignored file doesn't count.
    mkdirSync(join(dir, "ignored"));
    writeFileSync(join(dir, "ignored", "x"), "x");
    expect((await wcOf()).unrecorded).toBeUndefined();
    // A recorded file edited, a new file, a recorded file deleted: each counts.
    writeFileSync(join(dir, "f2"), "two\nmore\n");
    expect((await wcOf()).unrecorded).toBe(true);
    jj(dir, "status");
    writeFileSync(join(dir, "f5"), "five\n");
    expect((await wcOf()).unrecorded).toBe(true);
    jj(dir, "status");
    rmSync(join(dir, "f1"));
    expect((await wcOf()).unrecorded).toBe(true);
    jj(dir, "status");
    expect((await wcOf()).unrecorded).toBeUndefined();
  });

  it("says what jj said about a revset that doesn't resolve", async () => {
    const dir = jjRepo();
    const { paseo, agentId } = paseoAt(dir);
    const changes = await readProjectChanges(paseo, agentId, "nope", null);
    expect(changes).toMatchObject({ ok: false, reason: "unavailable" });
    expect(!changes.ok && changes.message).toMatch(/nope/);
  });

  it("lists commits with change ids and commit ids, @ marked", async () => {
    const dir = jjRepo();
    const { paseo, agentId } = paseoAt(dir);
    const commits = await readProjectCommits(paseo, agentId);
    if (!commits.ok) throw new Error(commits.message);
    expect(commits.vcs).toBe("jj");
    expect(commits.commits.map((c) => [c.subject, c.workingCopy])).toEqual([
      ["", true],
      ["one", false],
    ]);
    for (const c of commits.commits) {
      expect(c.changeId).toMatch(/^[k-z]{8}$/);
      expect(c.shortSha).toMatch(/^[0-9a-f]{8}$/);
    }
    expect([commits.ahead, commits.behind, commits.base]).toEqual([2, 0, "main@origin"]);
  });

  it("gives each commit what the graph draws from", async () => {
    const dir = jjRepo();
    // jj names working copies only once there is more than one workspace.
    jj(dir, "workspace", "add", join(dir, "..", "second"));
    const { paseo, agentId } = paseoAt(dir);
    const commits = await readProjectCommits(paseo, agentId, "::@", true);
    if (!commits.ok) throw new Error(commits.message);
    expect([commits.revs, commits.graph]).toEqual(["::@", true]);
    expect(commits.commits.map((c) => c.subject)).toEqual(["", "one", "root", ""]);
    const [wc, one, root, zero] = commits.commits;
    expect(wc!.parents).toEqual([one!.sha]);
    expect(one!.parents).toEqual([root!.sha]);
    expect(zero!.parents).toEqual([]);
    expect([wc!.immutable, root!.immutable, zero!.immutable]).toEqual([false, true, true]);
    expect(wc!.workingCopies).toEqual(["default"]);
    expect(root!.refs).toContain("main");
    expect(layoutGraph(commits.commits.map((c) => ({ id: c.sha, parents: c.parents ?? [] }))).lanes).toBe(1);
  });

  it("lays a merge out in two lanes", async () => {
    const dir = jjRepo();
    jj(dir, "new", "root()+", "-m", "side");
    writeFileSync(join(dir, "f3"), "three\n");
    jj(dir, "new", 'description(substring:"one")', 'description(substring:"side")', "-m", "merge");
    const { paseo, agentId } = paseoAt(dir);
    const commits = await readProjectCommits(paseo, agentId, "::@ ~ root()", true);
    if (!commits.ok) throw new Error(commits.message);
    expect(commits.commits[0]!.parents).toHaveLength(2);
    const layout = layoutGraph(commits.commits.map((c) => ({ id: c.sha, parents: c.parents ?? [] })));
    expect(layout.lanes).toBe(2);
    expect(layout.edges.filter((edge) => edge.fromRow === 0)).toHaveLength(2);
  });

  it("finds no pull request without bookmarks, and asks gh nothing", async () => {
    const dir = jjRepo();
    const { paseo, agentId } = paseoAt(dir);
    expect(await readProjectPullRequest(paseo, agentId)).toMatchObject({ ok: true, pullRequest: null, lookup: null });
  });
});

describe("git at a detached HEAD", { timeout: 30_000 }, () => {
  function detached(): string {
    const dir = mkdtempSync(join(tmpdir(), "genui-detached-"));
    dirs.push(dir);
    git(dir, "init", "-q", "-b", "main");
    writeFileSync(join(dir, "root"), "root\n");
    git(dir, "add", "root");
    git(dir, "commit", "-q", "-m", "root");
    writeFileSync(join(dir, "a"), "a\n");
    git(dir, "add", "a");
    git(dir, "commit", "-q", "-m", "a");
    git(dir, "checkout", "-q", "--detach", "HEAD");
    writeFileSync(join(dir, "b"), "b\n");
    git(dir, "add", "b");
    git(dir, "commit", "-q", "-m", "b");
    return dir;
  }

  it("shows changes against the base branch", async () => {
    const dir = detached();
    const { paseo, agentId } = paseoAt(dir);
    const changes = await readProjectChanges(paseo, agentId, null, null);
    expect(changes.ok && [changes.scope, changes.files.map((f) => f.path)]).toEqual([
      expect.objectContaining({ kind: "branch", branch: null, base: "main" }),
      ["b"],
    ]);
  });

  it("reads a git range and lists commits with HEAD, branches and parents", async () => {
    const dir = detached();
    const { paseo, agentId } = paseoAt(dir);
    const changes = await readProjectChanges(paseo, agentId, "main~1..HEAD", null);
    expect(changes.ok && changes.files.map((f) => f.path)).toEqual(["a", "b"]);
    const commits = await readProjectCommits(paseo, agentId, "HEAD", true);
    if (!commits.ok) throw new Error(commits.message);
    expect(commits.commits.map((c) => [c.subject, c.workingCopy, c.refs])).toEqual([
      ["b", true, []],
      ["a", false, ["main"]],
      ["root", false, []],
    ]);
    expect(commits.commits.map((c) => c.parents?.length)).toEqual([1, 1, 0]);
    expect(commits.commits[0]!.parents).toEqual([commits.commits[1]!.sha]);
  });

  it("finds no pull request with no branch here, without asking gh", async () => {
    const dir = detached();
    const { paseo, agentId } = paseoAt(dir);
    expect(await readProjectPullRequest(paseo, agentId)).toMatchObject({ ok: true, branch: null, pullRequest: null, lookup: null });
  });
});

describe("parseGitDiff", () => {
  it("reads kinds, renames, binaries and counts", () => {
    const raw = [
      "diff --git a/new b/new",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/new",
      "@@ -0,0 +1,2 @@",
      "+a",
      "+b",
      "diff --git a/old b/old",
      "deleted file mode 100644",
      "--- a/old",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-x",
      "diff --git a/from b/to",
      "similarity index 90%",
      "rename from from",
      "rename to to",
      "@@ -1,2 +1,2 @@",
      "-y",
      "+z",
      " same",
      "diff --git a/img.png b/img.png",
      "Binary files a/img.png and b/img.png differ",
    ].join("\n");
    const { files, patches } = parseGitDiff(raw);
    expect(files.map((f) => [f.path, f.kind, f.previousPath, f.additions, f.deletions, f.diff])).toEqual([
      ["new", "added", null, 2, 0, "inline"],
      ["old", "deleted", null, 0, 1, "inline"],
      ["to", "renamed", "from", 1, 1, "inline"],
      ["img.png", "modified", null, 0, 0, "binary"],
    ]);
    expect(patches.map((p) => p.path)).toEqual(["new", "old", "to"]);
  });
});

describe("parseLog", () => {
  it("reads every field after the separator", () => {
    const commits = parseLog("\x1fa\x1fa1\x1fk1\x1fs\x1fT\x1f1\x1f1\x1f\x1fmain\x1fp1 p2\x1f1\x1f\x1f1\x1fdefault other\n");
    expect(commits).toEqual([
      expect.objectContaining({
        sha: "a",
        changeId: "k1",
        workingCopy: true,
        refs: ["main"],
        parents: ["p1", "p2"],
        immutable: true,
        conflict: false,
        divergent: true,
        workingCopies: ["default", "other"],
      }),
    ]);
  });
});

describe("revision arguments", () => {
  it("reads targets, revs and pull request refs, refusing options", () => {
    expect(parseChangesTarget("trunk()..@").ok && parseChangesTarget("trunk()..@")).toMatchObject({ value: { kind: "rev", rev: "trunk()..@" } });
    expect(parseChangesTarget("ABCDEF1")).toMatchObject({ value: { kind: "commit", sha: "abcdef1" } });
    expect(parseChangesTarget("--output=/tmp/x").ok).toBe(false);
    expect(parseRev("a\nb", "x").ok).toBe(false);
    expect(parsePullRequestRef("#42")).toEqual({ ok: true, value: 42 });
    expect(parsePullRequestRef("feat/x")).toEqual({ ok: true, value: "feat/x" });
    expect(parsePullRequestRef("--web").ok).toBe(false);
    expect(parsePullRequestRef(0).ok).toBe(false);
  });

  it("reads owner/repo#number as another repository's pull request", () => {
    expect(parsePullRequestRef("anh-chu/paseo-plugin-genui#12")).toEqual({ ok: true, value: { repo: "anh-chu/paseo-plugin-genui", number: 12 } });
    expect(parsePullRequestRef(" acme/worker.js#7 ")).toEqual({ ok: true, value: { repo: "acme/worker.js", number: 7 } });
    for (const value of ["acme/worker#0", "-acme/worker#1", "acme#1", "acme/worker/x#1", "acme/worker#", "acme/worker#1 --web"]) {
      expect(parsePullRequestRef(value).ok, value).toBe(false);
    }
  });

  it("reads a pull request URL, keeping its host so gh doesn't fall back to GH_HOST", () => {
    for (const value of [
      "https://github.com/acme/worker/pull/142",
      "https://github.com/acme/worker/pull/142/files",
      "https://github.com/acme/worker/pull/142?w=1",
      "https://github.com/acme/worker/pull/142#issuecomment-1",
      "HTTPS://GitHub.com/acme/worker/pull/142",
    ]) {
      expect(parsePullRequestRef(value), value).toEqual({ ok: true, value: { repo: "github.com/acme/worker", number: 142 } });
    }
    expect(parsePullRequestRef("https://git.example.com/acme/worker/pull/3")).toEqual({
      ok: true,
      value: { repo: "git.example.com/acme/worker", number: 3 },
    });
    expect(pullRequestRefLabel({ repo: "github.com/acme/worker", number: 142 })).toBe("acme/worker#142");
    expect(pullRequestRefLabel({ repo: "git.example.com/acme/worker", number: 3 })).toBe("git.example.com/acme/worker#3");
    for (const value of [
      "http://github.com/acme/worker/pull/1",
      "https://github.com/acme/worker/issues/1",
      "https://github.com/acme/worker/pull/0",
      "https://github.com/acme/worker/pull/1 --web",
      "https://github.com/-acme/worker/pull/1",
    ]) {
      expect(parsePullRequestRef(value).ok, value).toBe(false);
    }
  });

  it("refuses a pr longer than the RPC accepts, padding included", () => {
    const url = "https://github.com/acme/worker/pull/142";
    const longest = `${url}#${"a".repeat(MAX_PULL_REQUEST_REF - url.length - 1)}`;
    expect(parsePullRequestRef(longest).ok).toBe(true);
    expect(parsePullRequestRef(`${longest}a`).ok).toBe(false);
    expect(parsePullRequestRef(`12${" ".repeat(MAX_PULL_REQUEST_REF - 1)}`).ok).toBe(false);
  });
});
