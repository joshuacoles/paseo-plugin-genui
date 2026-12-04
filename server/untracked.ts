// New files git doesn't track yet, for Changes in git and for a jj working copy read from disk.
import { execFile } from "node:child_process";
import { open } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { ChangedFile, FilePatch } from "../shared/core/project";

const execFileAsync = promisify(execFile);

async function runGit(cwd: string, args: readonly string[]): Promise<{ ok: true; stdout: string } | { ok: false }> {
  try {
    const { stdout } = await execFileAsync("git", [...args], { cwd, maxBuffer: 8 * 1024 * 1024, timeout: 10_000 });
    return { ok: true, stdout };
  } catch {
    return { ok: false };
  }
}

/** Untracked files listed at most; past this the list says it was cut short. */
const MAX_UNTRACKED = 200;
/** Untracked files larger than this are listed without their text. */
const MAX_UNTRACKED_BYTES = 256 * 1024;

/** New files git doesn't track yet (ignored ones left out), each as an addition with its text as the patch. */
export async function readUntracked(
  cwd: string,
): Promise<{ files: ChangedFile[]; patches: FilePatch[]; truncated: boolean }> {
  const listed = await runGit(cwd, ["ls-files", "--others", "--exclude-standard", "-z"]);
  if (!listed.ok) return { files: [], patches: [], truncated: false };
  const all = listed.stdout.split("\0").filter((entry) => entry !== "");
  const paths = all.slice(0, MAX_UNTRACKED);
  const files: ChangedFile[] = [];
  const patches: FilePatch[] = [];
  await Promise.all(
    paths.map(async (relative) => {
      let content: Buffer | null = null;
      try {
        const handle = await open(path.join(cwd, relative), "r");
        try {
          const { size } = await handle.stat();
          if (size <= MAX_UNTRACKED_BYTES) content = await handle.readFile();
        } finally {
          await handle.close();
        }
      } catch {
        return;
      }
      const binary = content !== null && content.includes(0);
      const text = content === null || binary ? null : content.toString("utf8");
      const lines = text === null || text === "" ? [] : text.replace(/\n$/, "").split("\n");
      files.push({
        path: relative,
        previousPath: null,
        kind: "added",
        additions: lines.length,
        deletions: 0,
        untracked: true,
        diff: binary ? "binary" : text === null ? "too-large" : "inline",
      });
      if (lines.length > 0) {
        patches.push({ path: relative, patch: [`@@ -0,0 +1,${lines.length} @@`, ...lines.map((line) => `+${line}`)].join("\n"), truncated: false });
      }
    }),
  );
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { files, patches, truncated: all.length > paths.length };
}

