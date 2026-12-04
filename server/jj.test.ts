import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseChangesTarget, parsePullRequestRef, parseRev } from "../shared/core/project";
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

describe.skipIf(!hasJj)("jj workspaces", () => {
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

  it("draws the graph for a revset", async () => {
    const dir = jjRepo();
    const { paseo, agentId } = paseoAt(dir);
    const commits = await readProjectCommits(paseo, agentId, "::@", true);
    if (!commits.ok) throw new Error(commits.message);
    expect(commits.revs).toBe("::@");
    expect(commits.graph?.[0]).toMatchObject({ commit: 0 });
    expect(commits.graph?.[0]?.graph).toContain("@");
    expect(commits.commits.map((c) => c.subject)).toEqual(["", "one", "root", ""]);
  });

  it("finds no pull request without bookmarks, and asks gh nothing", async () => {
    const dir = jjRepo();
    const { paseo, agentId } = paseoAt(dir);
    expect(await readProjectPullRequest(paseo, agentId)).toMatchObject({ ok: true, pullRequest: null, lookup: null });
  });
});

describe("git at a detached HEAD", () => {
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

  it("reads a git range and draws a graph with HEAD marked", async () => {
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
    expect(commits.graph?.every((row) => row.graph.startsWith("*") || row.commit === null)).toBe(true);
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
  it("keeps connector lines as graph rows", () => {
    const { commits, rows } = parseLog("@  \x1fa\x1fa1\x1fk1\x1fs\x1fT\x1f1\x1f1\x1f\x1fmain\n~  (elided revisions)\n", true);
    expect(commits[0]).toMatchObject({ sha: "a", changeId: "k1", workingCopy: true, refs: ["main"] });
    expect(rows).toEqual([
      { graph: "@", commit: 0 },
      { graph: "~  (elided revisions)", commit: null },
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
});
