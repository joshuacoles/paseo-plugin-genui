import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { agentStorageDir, loadAgentFile, resolveFileTarget } from "./data-source";

const root = mkdtempSync(join(os.tmpdir(), "genui-target-"));
const outside = mkdtempSync(join(os.tmpdir(), "genui-outside-"));
mkdirSync(join(root, "client"));
writeFileSync(join(root, "client", "a.tsx"), "x");
writeFileSync(join(outside, "notes.md"), "# n");
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

let n = 0;
function paseoIn(cwd: string) {
  const paseo = {
    // As the SDK's handles do: a fresh ref() knows nothing until refresh() fetches the agent.
    agents: { ref: () => ({ current: () => null, refresh: async () => ({ agent: { cwd, workspaceId: "w1" } }) }) },
    workspaces: { list: async () => ({ entries: [{ id: "w1", workspaceDirectory: root }] }) },
  } as unknown as Parameters<typeof resolveFileTarget>[0];
  return { paseo, agentId: `agent-target-${Date.now()}-${n++}` };
}

describe("resolveFileTarget", () => {
  it("keeps a file inside the workspace relative to its root, as Paseo's viewer wants it", async () => {
    const { paseo, agentId } = paseoIn(join(root, "client"));
    // The agent works in a subfolder, but paths resolve from the workspace root.
    expect(await resolveFileTarget(paseo, agentId, "client/a.tsx")).toMatchObject({ ok: true, path: "client/a.tsx", kind: "file", workspaceId: "w1" });
    expect(await resolveFileTarget(paseo, agentId, join(root, "client", "a.tsx"))).toMatchObject({ path: "client/a.tsx" });
  });

  it("gives files outside the workspace absolute", async () => {
    const { paseo, agentId } = paseoIn(root);
    expect(await resolveFileTarget(paseo, agentId, join(outside, "notes.md"))).toMatchObject({ ok: true, path: join(outside, "notes.md"), kind: "file" });
  });

  it("finds thread storage and the home folder", async () => {
    const { paseo, agentId } = paseoIn(root);
    mkdirSync(agentStorageDir(agentId), { recursive: true });
    writeFileSync(join(agentStorageDir(agentId), "r.json"), "{}");
    expect(await resolveFileTarget(paseo, agentId, "$BB_THREAD_STORAGE/r.json")).toMatchObject({ path: join(agentStorageDir(agentId), "r.json"), kind: "file" });
    expect(await resolveFileTarget(paseo, agentId, "~")).toMatchObject({ absolute: os.homedir(), kind: "directory" });
    rmSync(agentStorageDir(agentId), { recursive: true, force: true });
  });

  it("says when a file doesn't exist, and a folder is a folder", async () => {
    const { paseo, agentId } = paseoIn(root);
    expect(await resolveFileTarget(paseo, agentId, "client/missing.tsx")).toMatchObject({ ok: true, kind: "missing" });
    expect(await resolveFileTarget(paseo, agentId, "client")).toMatchObject({ path: "client", kind: "directory" });
  });
});

describe("loadAgentFile from /tmp", () => {
  it("says a missing /tmp file is missing, not outside the allowed folders", async () => {
    const { paseo, agentId } = paseoIn(root);
    const result = await loadAgentFile(paseo, agentId, `/tmp/genui-missing-${Date.now()}.json`);
    expect(result).toEqual({ ok: false, error: "file not found" });
  });
});
