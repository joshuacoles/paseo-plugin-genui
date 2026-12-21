import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  detectGitBranches,
  pullRequestInfo,
  pullRequestProblem,
  readProjectChanges,
  readProjectCommits,
  readProjectPullRequest,
} from "./project";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function repo(): { dir: string; git: (...args: string[]) => void; commit: (name: string) => void } {
  const dir = mkdtempSync(join(tmpdir(), "genui-base-"));
  dirs.push(dir);
  const git = (...args: string[]) => {
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, stdio: "ignore" });
  };
  const commit = (name: string) => {
    writeFileSync(join(dir, name), name);
    git("add", name);
    git("commit", "-m", name);
  };
  git("init", "-q", "-b", "main");
  commit("root");
  return { dir, git, commit };
}

describe("detectGitBranches", () => {
  it("picks dev for a branch cut from dev, not the default branch", async () => {
    const { dir, git, commit } = repo();
    git("checkout", "-q", "-b", "dev");
    for (const n of ["d1", "d2", "d3"]) commit(n);
    git("checkout", "-q", "-b", "fix/thing");
    commit("mine");
    const info = await detectGitBranches(dir);
    expect(info.ok && info.base).toBe("dev");
  });

  it("keeps main for a branch cut from main", async () => {
    const { dir, git, commit } = repo();
    git("checkout", "-q", "-b", "dev");
    commit("d1");
    git("checkout", "-q", "main");
    git("checkout", "-q", "-b", "fix/thing");
    commit("mine");
    const info = await detectGitBranches(dir);
    expect(info.ok && info.base).toBe("main");
  });

  it("treats dev itself as on its base", async () => {
    const { dir, git, commit } = repo();
    git("checkout", "-q", "-b", "dev");
    commit("d1");
    const info = await detectGitBranches(dir);
    expect(info.ok && info.base).toBe("dev");
  });

  it("uses local dev when it is ahead of a stale origin/dev", async () => {
    const { dir, git, commit } = repo();
    git("checkout", "-q", "-b", "dev");
    git("update-ref", "refs/remotes/origin/dev", "HEAD");
    for (const n of ["d1", "d2", "d3"]) commit(n);
    git("checkout", "-q", "-b", "fix/thing");
    commit("mine");
    const info = await detectGitBranches(dir);
    expect(info.ok && info.baseRef).toBe("dev");
  });

  it("prefers upstream/main when the fork's origin/main and local main lag behind", async () => {
    const { dir, git, commit } = repo();
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    for (const n of ["u1", "u2", "u3"]) commit(n);
    git("update-ref", "refs/remotes/upstream/main", "HEAD");
    git("checkout", "-q", "-b", "feat/x");
    commit("mine");
    git("branch", "-f", "main", "refs/remotes/origin/main");
    const info = await detectGitBranches(dir);
    expect(info.ok && [info.base, info.baseRef]).toEqual(["upstream/main", "upstream/main"]);
  });

  it("keeps main for a branch from main that is already merged into dev", async () => {
    const { dir, git, commit } = repo();
    git("checkout", "-q", "-b", "fix/thing");
    commit("mine");
    git("checkout", "-q", "-b", "dev", "main");
    commit("d1");
    git("merge", "-q", "--no-ff", "-m", "merge", "fix/thing");
    git("checkout", "-q", "fix/thing");
    const info = await detectGitBranches(dir);
    expect(info.ok && info.base).toBe("main");
  });
});

let agentCount = 0;
/** A Paseo API whose agent works in `cwd` (null: an agent whose workspace can't be found). Each call is a new agent, so the cwd cache doesn't carry over. */
function paseoAt(cwd: string | null) {
  const paseo = {
    agents: { ref: () => ({ current: () => (cwd === null ? null : { cwd }), refresh: async () => null }) },
  } as unknown as Parameters<typeof readProjectChanges>[0];
  return { paseo, agentId: `agent-test-${Date.now()}-${agentCount++}` };
}

/** main with `root`; feat/x with a commit `mine`, `root` edited, an untracked file and an ignored one. */
function branchWithWork() {
  const { dir, git, commit } = repo();
  writeFileSync(join(dir, ".gitignore"), "ignored/\n");
  git("add", ".gitignore");
  git("commit", "-q", "-m", "ignore");
  git("checkout", "-q", "-b", "feat/x");
  commit("mine");
  writeFileSync(join(dir, "root"), "root\nedited\n");
  writeFileSync(join(dir, "new.txt"), "one\ntwo\n");
  mkdirSync(join(dir, "ignored"));
  writeFileSync(join(dir, "ignored", "x.txt"), "x");
  return { dir, git };
}

describe("readProjectChanges", () => {
  it("shows the branch's commits, uncommitted edits and untracked files by default", async () => {
    const { dir } = branchWithWork();
    const { paseo, agentId } = paseoAt(dir);
    const changes = await readProjectChanges(paseo, agentId, null, null);
    if (!changes.ok) throw new Error(changes.message);
    expect(changes.scope).toMatchObject({ kind: "branch", base: "main", onBase: false });
    expect(changes.files.map((f) => [f.path, f.kind, f.untracked])).toEqual([
      ["mine", "added", false],
      ["root", "modified", false],
      ["new.txt", "added", true],
    ]);
    expect(changes.patches.find((p) => p.path === "new.txt")?.patch).toBe("@@ -0,0 +1,2 @@\n+one\n+two");
  });

  it("shows only what isn't committed for 'uncommitted'", async () => {
    const { dir } = branchWithWork();
    const { paseo, agentId } = paseoAt(dir);
    const changes = await readProjectChanges(paseo, agentId, "uncommitted", null);
    expect(changes.ok && changes.files.map((f) => f.path)).toEqual(["root", "new.txt"]);
  });

  it("shows one commit's files for a sha, without untracked ones", async () => {
    const { dir } = branchWithWork();
    const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: dir }).toString().trim();
    const { paseo, agentId } = paseoAt(dir);
    const changes = await readProjectChanges(paseo, agentId, sha, null);
    expect(changes.ok && changes.files.map((f) => f.path)).toEqual(["mine"]);
  });

  it("keeps untracked files to the path filter", async () => {
    const { dir } = branchWithWork();
    const { paseo, agentId } = paseoAt(dir);
    const changes = await readProjectChanges(paseo, agentId, null, ["new.txt"]);
    expect(changes.ok && changes.files.map((f) => f.path)).toEqual(["new.txt"]);
  });
});

describe("an agent whose workspace can't be found", () => {
  it("gets an error, not demo data", async () => {
    const reads = [
      (p: ReturnType<typeof paseoAt>) => readProjectChanges(p.paseo, p.agentId, null, null),
      (p: ReturnType<typeof paseoAt>) => readProjectCommits(p.paseo, p.agentId),
      (p: ReturnType<typeof paseoAt>) => readProjectPullRequest(p.paseo, p.agentId),
    ];
    for (const read of reads) {
      expect(await read(paseoAt(null))).toMatchObject({ ok: false, reason: "no-environment" });
    }
  });
});

describe("readProjectCommits", () => {
  it("lists the branch's commits with how far it is ahead and behind", async () => {
    const { dir, git, commit } = repo();
    git("checkout", "-q", "-b", "feat/x");
    commit("a");
    commit("b");
    git("checkout", "-q", "main");
    commit("m1");
    git("checkout", "-q", "feat/x");
    const { paseo, agentId } = paseoAt(dir);
    const commits = await readProjectCommits(paseo, agentId);
    if (!commits.ok) throw new Error(commits.message);
    expect(commits.commits.map((c) => c.subject)).toEqual(["b", "a"]);
    expect([commits.ahead, commits.behind, commits.onBase]).toEqual([2, 1, false]);
  });

  it("lists the latest commits on the base branch itself", async () => {
    const { dir, commit } = repo();
    commit("m1");
    const { paseo, agentId } = paseoAt(dir);
    const commits = await readProjectCommits(paseo, agentId);
    expect(commits.ok && [commits.onBase, commits.commits.map((c) => c.subject)]).toEqual([true, ["m1", "root"]]);
  });
});

describe("readProjectPullRequest for owner/repo#number", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("asks gh for that repository's pull request, with no checkout of it here", async () => {
    const dir = mkdtempSync(join(tmpdir(), "genui-pr-"));
    dirs.push(dir);
    const bin = join(dir, "bin");
    const work = join(dir, "work");
    mkdirSync(bin);
    mkdirSync(work);
    // A stand-in gh that records its arguments and answers like `gh pr view --json`.
    writeFileSync(
      join(bin, "gh"),
      `#!/bin/sh\nprintf '%s\\n' "$@" > "${join(dir, "args")}"\necho '{"number":12,"title":"Elsewhere","url":"https://github.com/acme/worker/pull/12","state":"OPEN","baseRefName":"main","headRefName":"feat/y"}'\n`,
    );
    chmodSync(join(bin, "gh"), 0o755);
    vi.stubEnv("PATH", `${bin}:${process.env.PATH ?? ""}`);
    const { paseo, agentId } = paseoAt(work);
    const result = await readProjectPullRequest(paseo, agentId, { repo: "acme/worker", number: 12 });
    expect(result).toMatchObject({
      ok: true,
      lookup: "acme/worker#12",
      pullRequest: { number: 12, title: "Elsewhere", baseRef: "main", headRef: "feat/y" },
    });
    const args = readFileSync(join(dir, "args"), "utf8").trim().split("\n");
    expect(args.slice(0, 3)).toEqual(["pr", "view", "12"]);
    expect(args.slice(-2)).toEqual(["--repo", "acme/worker"]);

    // A URL's repository keeps its host for gh, and the card names it without github.com.
    const fromUrl = await readProjectPullRequest(paseo, agentId, { repo: "github.com/acme/worker", number: 12 });
    expect(fromUrl).toMatchObject({ ok: true, lookup: "acme/worker#12", pullRequest: { number: 12 } });
    expect(readFileSync(join(dir, "args"), "utf8").trim().split("\n").slice(-2)).toEqual(["--repo", "github.com/acme/worker"]);
  });
});

describe("pullRequestProblem", () => {
  it("treats 'no pull request' as an answer, not a failure", () => {
    expect(pullRequestProblem({ stderr: 'no pull requests found for branch "feat/x"\n' })).toBeNull();
  });

  it("says why gh failed", () => {
    expect(pullRequestProblem({ code: "ENOENT" })).toMatch(/isn't installed/);
    expect(pullRequestProblem({ stderr: "To get started with GitHub CLI, please run:  gh auth login" })).toMatch(/gh auth login/);
    expect(pullRequestProblem({ killed: true })).toMatch(/too long/);
    expect(pullRequestProblem({ stderr: "\nHTTP 502: Bad Gateway\nmore" })).toBe("Couldn't read the pull request: HTTP 502: Bad Gateway");
  });
});

describe("pullRequestInfo", () => {
  const base = { number: 7, title: "T", url: "https://github.com/a/b/pull/7", state: "OPEN", baseRefName: "main", headRefName: "feat/x" };

  it("names the failing checks and says the checks need attention", () => {
    const info = pullRequestInfo(
      {
        ...base,
        mergeStateStatus: "UNSTABLE",
        statusCheckRollup: [
          { name: "lint", conclusion: "SUCCESS" },
          { name: "test", conclusion: "FAILURE", detailsUrl: "https://ci/1" },
          { context: "deploy", state: "ERROR", targetUrl: "javascript:alert(1)" },
          { name: "e2e", conclusion: "", status: "IN_PROGRESS" },
        ],
      },
      "main",
      "feat/x",
    );
    expect(info.failedChecks).toEqual([
      { name: "test", url: "https://ci/1" },
      { name: "deploy", url: null },
    ]);
    expect(info.checks).toEqual({ state: "failing", passed: 1, failed: 2, pending: 1, total: 4 });
    expect(info.attention).toBe("checks_failed");
  });

  it("is ready to merge when approved, clean and green", () => {
    const info = pullRequestInfo(
      { ...base, reviewDecision: "APPROVED", mergeStateStatus: "CLEAN", statusCheckRollup: [{ name: "ci", conclusion: "SUCCESS" }] },
      "main",
      "feat/x",
    );
    expect([info.attention, info.mergeability, info.review.state]).toEqual(["ready_to_merge", "mergeable", "approved"]);
  });

  it("waits for checks still running before anything else", () => {
    const info = pullRequestInfo({ ...base, statusCheckRollup: [{ name: "ci", status: "QUEUED" }] }, "main", "feat/x");
    expect(info.attention).toBe("checks_pending");
  });

  it("reads merged and closed pull requests", () => {
    expect(pullRequestInfo({ ...base, state: "MERGED" }, "main", null).attention).toBe("merged");
    expect(pullRequestInfo({ ...base, state: "CLOSED" }, "main", null).state).toBe("closed");
  });
});
