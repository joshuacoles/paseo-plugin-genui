// Reading a jj workspace for Changes, Commits and PullRequest. jj commits as
// you go, so "uncommitted" means the working-copy change `@`, git's HEAD is
// detached, and revisions are revsets.
import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import { promisify } from "node:util";
import {
  matchesPathFilter,
  MAX_COMMITS,
  type ChangedFile,
  type ChangeKind,
  type ChangesResult,
  type ChangesScope,
  type ChangesTarget,
  type CommitInfo,
  type CommitsResult,
  type FilePatch,
  type ProjectFailure,
} from "../shared/core/project";

const execFileAsync = promisify(execFile);

type Run = { ok: true; stdout: string } | { ok: false; error: string; missing: boolean };

async function run(command: string, cwd: string, args: readonly string[]): Promise<Run> {
  try {
    const { stdout } = await execFileAsync(command, [...args], { cwd, maxBuffer: 16 * 1024 * 1024, timeout: 15_000 });
    return { ok: true, stdout };
  } catch (cause) {
    const error = cause as { code?: unknown; stderr?: unknown; message?: unknown };
    const stderr = typeof error.stderr === "string" ? error.stderr.trim() : "";
    return {
      ok: false,
      error: stderr || (typeof error.message === "string" ? error.message : String(cause)),
      missing: error.code === "ENOENT",
    };
  }
}

/**
 * jj without colour or a pager. `snapshot: false` reads the repository as last
 * recorded, without recording the working copy first; reads that show the
 * working copy's files need the snapshot.
 */
export function runJj(cwd: string, args: readonly string[], snapshot = false): Promise<Run> {
  return run("jj", cwd, ["--no-pager", "--color=never", ...(snapshot ? [] : ["--ignore-working-copy"]), ...args]);
}

const jjRootCache = new Map<string, { at: number; root: Promise<string | null> }>();
const JJ_ROOT_MS = 60_000;

/**
 * The jj workspace root when `cwd` is in a jj workspace of its own, else null.
 * A plain git worktree inside a jj checkout finds the parent's `.jj` too, and
 * jj run there would act on the parent; so jj's root has to be git's top level
 * (or, without git, contain `cwd`).
 */
export function jjWorkspaceRoot(cwd: string): Promise<string | null> {
  const cached = jjRootCache.get(cwd);
  if (cached !== undefined && Date.now() - cached.at < JJ_ROOT_MS) return cached.root;
  const root = (async () => {
    const jj = await runJj(cwd, ["workspace", "root"]);
    if (!jj.ok) return null;
    const jjRoot = await realpath(jj.stdout.trim()).catch(() => null);
    if (jjRoot === null) return null;
    const git = await run("git", cwd, ["rev-parse", "--show-toplevel"]);
    if (git.ok) {
      const gitRoot = await realpath(git.stdout.trim()).catch(() => null);
      return gitRoot === jjRoot ? jjRoot : null;
    }
    const here = await realpath(cwd).catch(() => cwd);
    return here === jjRoot || here.startsWith(`${jjRoot}/`) ? jjRoot : null;
  })();
  jjRootCache.set(cwd, { at: Date.now(), root });
  return root;
}

function failure(reason: ProjectFailure["reason"], message: string): ProjectFailure {
  return { ok: false, reason, message };
}

function jjFailure(result: Extract<Run, { ok: false }>): ProjectFailure {
  if (result.missing) return failure("unavailable", "jj isn't installed, so this jj workspace can't be read");
  const line = result.error.split("\n").find((each) => each.trim() !== "") ?? result.error;
  return failure("unavailable", line.replace(/^Error:\s*/, "jj: "));
}

// ── Diffs ───────────────────────────────────────────────────────────────────

/** Files and per-file patches from a git-format diff (`jj diff --git`, `git diff`). */
export function parseGitDiff(raw: string): { files: ChangedFile[]; patches: FilePatch[] } {
  const files: ChangedFile[] = [];
  const patches: FilePatch[] = [];
  for (const chunk of raw.split(/^diff --git /m)) {
    if (!chunk.trim()) continue;
    const lines = chunk.split("\n");
    const header = / b\/(.+)$/.exec(lines[0] ?? "");
    let filePath = header?.[1]?.trim() ?? null;
    let previousPath: string | null = null;
    let kind: ChangeKind = "modified";
    let binary = false;
    const hunkStart = lines.findIndex((line) => line.startsWith("@@"));
    const meta = hunkStart === -1 ? lines : lines.slice(0, hunkStart);
    for (const line of meta) {
      if (line.startsWith("new file mode")) kind = "added";
      else if (line.startsWith("deleted file mode")) kind = "deleted";
      else if (line.startsWith("rename from ")) {
        kind = "renamed";
        previousPath = line.slice("rename from ".length);
      } else if (line.startsWith("rename to ")) filePath = line.slice("rename to ".length);
      else if (line.startsWith("copy from ")) {
        kind = "copied";
        previousPath = line.slice("copy from ".length);
      } else if (line.startsWith("copy to ")) filePath = line.slice("copy to ".length);
      else if (line.startsWith("old mode") && kind === "modified") kind = "type_changed";
      else if (line.startsWith("Binary files") || line.startsWith("GIT binary patch")) binary = true;
    }
    if (filePath === null) continue;
    let additions = 0;
    let deletions = 0;
    const body = hunkStart === -1 ? [] : lines.slice(hunkStart);
    for (const line of body) {
      if (line.startsWith("+")) additions++;
      else if (line.startsWith("-")) deletions++;
    }
    files.push({ path: filePath, previousPath, kind, additions, deletions, untracked: false, diff: binary ? "binary" : "inline" });
    if (body.length > 0) patches.push({ path: filePath, patch: body.join("\n").trimEnd(), truncated: false });
  }
  return { files, patches };
}

/** The bookmark name trunk() stands for, as `master@origin`; `trunk()` when it has none. */
async function trunkName(cwd: string): Promise<string> {
  const result = await runJj(cwd, [
    "log", "-r", "trunk()", "--no-graph",
    "-T", 'remote_bookmarks.filter(|b| b.remote() != "git").map(|b| b.name() ++ "@" ++ b.remote()).join(" ") ++ "\\x1f" ++ local_bookmarks.map(|b| b.name()).join(" ")',
  ]);
  if (!result.ok) return "trunk()";
  const [remote = "", local = ""] = result.stdout.split("\x1f");
  return remote.trim().split(" ")[0] || local.trim().split(" ")[0] || "trunk()";
}

/** Bookmarks on the newest commit between trunk() and `@` that has any: the branch this work is on. */
export async function jjBranchBookmarks(cwd: string): Promise<string[]> {
  const result = await runJj(cwd, [
    "log", "-r", "(::@ ~ ::trunk()) & (bookmarks() | remote_bookmarks())", "-n", "1", "--no-graph",
    "-T", 'local_bookmarks.map(|b| b.name()).join("\\n") ++ "\\n" ++ remote_bookmarks.filter(|b| b.remote() != "git").map(|b| b.name()).join("\\n")',
  ]);
  if (!result.ok) return [];
  return [...new Set(result.stdout.split("\n").map((name) => name.trim()).filter((name) => name !== ""))];
}

const SEP = "\x1f";

/**
 * One template for every commit line: id, short id, change id, subject, author, time, @, empty,
 * bookmarks, parents, immutable, conflict, divergent, working copies.
 */
const LOG_TEMPLATE = [
  "commit_id",
  "commit_id.short(8)",
  "change_id.short(8)",
  "description.first_line()",
  "author.name()",
  'author.timestamp().utc().format("%s")',
  'if(current_working_copy, "1", "")',
  'if(empty, "1", "")',
  'bookmarks.join(" ")',
  'parents.map(|p| p.commit_id()).join(" ")',
  'if(immutable, "1", "")',
  'if(conflict, "1", "")',
  'if(divergent, "1", "")',
  'working_copies.map(|w| w.name()).join(" ")',
]
  .map((field) => `"\\x1f" ++ ${field}`)
  .join(" ++ ")
  .concat(' ++ "\\n"');

/** A commit from one log line's fields (after the graph). */
function commitFromFields(fields: readonly string[]): CommitInfo {
  const words = (value: string | undefined) => (value ?? "").split(" ").filter((word) => word !== "");
  const [sha = "", shortSha = "", changeId = "", subject = "", author = "", at = "0", wc = "", empty = "", refs = ""] = fields;
  return {
    parents: words(fields[9]),
    immutable: fields[10] === "1",
    conflict: fields[11] === "1",
    divergent: fields[12] === "1",
    workingCopies: words(fields[13]),
    sha,
    shortSha,
    changeId: changeId || null,
    subject,
    author,
    authoredAt: Number(at) || 0,
    workingCopy: wc === "1",
    empty: empty === "1",
    refs: refs.split(" ").filter((ref) => ref !== ""),
  };
}

/** Commits from `log` output, one per line as `\x1f<field>\x1f…`, newest first. */
export function parseLog(stdout: string, fromFields = commitFromFields): CommitInfo[] {
  const commits: CommitInfo[] = [];
  for (const line of stdout.split("\n")) {
    const at = line.indexOf(SEP);
    if (at !== -1) commits.push(fromFields(line.slice(at + 1).split(SEP)));
  }
  return commits;
}

export async function readJjChanges(
  cwd: string,
  target: ChangesTarget,
  filter: readonly string[] | null,
): Promise<ChangesResult> {
  let args: string[];
  let scope: ChangesScope;
  if (target.kind === "branch") {
    args = ["diff", "--from", "fork_point(trunk() | @)", "--to", "@"];
  } else if (target.kind === "uncommitted") {
    args = ["diff", "-r", "@"];
  } else {
    args = ["diff", "-r", target.kind === "commit" ? target.sha : target.rev];
  }
  // Diffs read the working copy, so jj records it first.
  const diff = await runJj(cwd, [...args, "--git"], true);
  if (!diff.ok) return jjFailure(diff);

  if (target.kind === "branch") {
    const [base, bookmarks, head] = await Promise.all([trunkName(cwd), jjBranchBookmarks(cwd), runJj(cwd, ["log", "-r", "@", "--no-graph", "-T", "change_id.short(8)"])]);
    scope = { kind: "branch", branch: bookmarks[0] ?? null, head: head.ok ? head.stdout.trim() : null, base, onBase: false, vcs: "jj" };
  } else if (target.kind === "uncommitted") {
    const wc = await runJj(cwd, ["log", "-r", "@", "--no-graph", "-T", 'change_id.short(8) ++ "\\x1f" ++ commit_id.short(8) ++ "\\x1f" ++ description.first_line()']);
    const [changeId = "@", commitId = "", description = ""] = wc.ok ? wc.stdout.split(SEP) : [];
    scope = { kind: "working-copy", changeId, commitId, description: description.trim() || null };
  } else {
    const rev = target.kind === "commit" ? target.sha : target.rev;
    // A description only when the revset is one change.
    const one = await runJj(cwd, ["log", "-r", rev, "-n", "2", "--no-graph", "-T", 'change_id.short(8) ++ " " ++ description.first_line() ++ "\\x1f"']);
    const entries = one.ok ? one.stdout.split(SEP).filter((entry) => entry.trim() !== "") : [];
    scope = { kind: "rev", rev, vcs: "jj", description: entries.length === 1 ? entries[0]!.trim() : null };
  }

  const parsed = parseGitDiff(diff.stdout);
  const files = parsed.files.filter(
    (f) => matchesPathFilter(f.path, filter) || (f.previousPath !== null && matchesPathFilter(f.previousPath, filter)),
  );
  return {
    ok: true,
    scope,
    files,
    totalFiles: parsed.files.length,
    filter,
    listTruncated: false,
    patches: parsed.patches.filter((p) => files.some((f) => f.path === p.path)),
    livePatches: true,
    takenAt: Date.now(),
    stored: false,
  };
}

export async function readJjCommits(cwd: string, revs: string | null, graph: boolean): Promise<CommitsResult> {
  const revset = revs ?? "trunk()..@";
  const log = await runJj(cwd, [
    "log", "-r", revset, "-n", String(MAX_COMMITS + 1), "--no-graph",
    "-T", LOG_TEMPLATE,
  ], true);
  if (!log.ok) return jjFailure(log);
  const commits = parseLog(log.stdout);
  const kept = commits.slice(0, MAX_COMMITS);

  const [base, bookmarks, head, behind] = await Promise.all([
    trunkName(cwd),
    jjBranchBookmarks(cwd),
    runJj(cwd, ["log", "-r", "@", "--no-graph", "-T", "change_id.short(8)"]),
    revs === null ? runJj(cwd, ["log", "-r", "@..trunk()", "--no-graph", "-T", '"x"']) : Promise.resolve(null),
  ]);
  return {
    ok: true,
    vcs: "jj",
    revs,
    branch: bookmarks[0] ?? null,
    checkout: "detached",
    head: head.ok ? head.stdout.trim() : null,
    base,
    onBase: false,
    ahead: revs === null ? kept.length : null,
    behind: behind?.ok ? behind.stdout.length : null,
    commits: kept,
    commitsTruncated: commits.length > MAX_COMMITS,
    graph,
    takenAt: Date.now(),
    stored: false,
  };
}

/** `owner/repo` of the jj repo's GitHub remote (upstream first, as in a fork), for gh where there is no git checkout. */
export async function jjGithubRepo(cwd: string): Promise<string | null> {
  const remotes = await runJj(cwd, ["git", "remote", "list"]);
  if (!remotes.ok) return null;
  const urls = new Map(
    remotes.stdout
      .split("\n")
      .map((line) => line.trim().split(/\s+/))
      .filter((parts) => parts.length >= 2)
      .map(([name, url]) => [name!, url!]),
  );
  for (const name of ["upstream", "origin"]) {
    const match = /github\.com[:/]([^/]+)\/([^/\s]+?)(?:\.git)?$/.exec(urls.get(name) ?? "");
    if (match) return `${match[1]}/${match[2]}`;
  }
  return null;
}
