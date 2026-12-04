import { describe, expect, it } from "vitest";
import { fixAllRequest, fixThisMessage, fixView, readFindings, severitySummary, type FindingsReport } from "./findings";
import type { Value } from "./types";

function report(items: Value): FindingsReport {
  const read = readFindings(items);
  if (!read.ok) throw new Error(read.error);
  return read.report;
}

describe("fixAllRequest", () => {
  it("asks only for findings that still need a fix", () => {
    const message = fixAllRequest(
      report([
        { severity: "high", title: "Still broken", file: "a.ts", line: 3, status: "open" },
        { severity: "high", title: "Already fixed", status: "fixed" },
        { severity: "medium", title: "Confirmed", status: "confirmed" },
        { severity: "low", title: "Disputed", status: "rejected" },
        { severity: "low", title: "Handed over", status: "deferred", owner: "shared shell" },
      ]),
    );
    expect(message).toBe(
      [
        "Fix all 2 open findings (1 high, 1 low):",
        "- a.ts:3 high: Still broken",
        "- low: Handed over — deferred to shared shell",
      ].join("\n"),
    );
  });

  it("is null when nothing is left to fix", () => {
    expect(fixAllRequest(report([{ severity: "high", title: "Done", status: "confirmed" }]))).toBeNull();
  });

  it("asks for everything when findings carry no status", () => {
    expect(fixAllRequest(report([{ severity: "low", title: "A" }, { severity: "low", title: "B" }]))).toMatch(
      /^Fix all 2 findings \(2 low\):/,
    );
  });
});

describe("fixThisMessage", () => {
  it("quotes a reviewer's short proposal", () => {
    const [item] = report({
      verdict: "fix-required",
      findings: [{ severity: "P1", area: "input", issue: "Escape leaves the game paused", fix: "Resume on drawer close." }],
    }).findings;
    expect(fixThisMessage(item!)).toBe("Fix Escape leaves the game paused (input). Suggested fix: Resume on drawer close.");
  });

  it("leaves code fixes out of the message", () => {
    const [item] = report([{ severity: "high", title: "Off by one", file: "a.ts", line: 1, fix: "i <= n" }]).findings;
    expect(fixThisMessage(item!)).toBe("Fix Off by one at a.ts:1");
  });
});

describe("severitySummary", () => {
  it("counts most severe first in the report's words", () => {
    const { findings, scale } = report([
      { severity: "low", title: "a" },
      { severity: "high", title: "b" },
      { severity: "low", title: "c" },
    ]);
    expect(severitySummary(findings, scale)).toBe("1 high · 2 low");
  });
});

describe("fixView", () => {
  it("shows a proposal as text, code as code and a patch as a patch", () => {
    expect(fixView({ kind: "proposal", text: "Do x" })).toEqual({ kind: "text", text: "Do x" });
    expect(fixView({ kind: "code", code: "x()" })).toEqual({ kind: "code", code: "x()" });
    expect(fixView({ kind: "patch", patch: "--- a\n+++ b" })).toEqual({ kind: "patch", patch: "--- a\n+++ b" });
  });

  it("turns edits into a patch once the file is read", () => {
    const view = fixView(
      { kind: "edits", edits: [{ start: { line: 1, column: 7 }, end: { line: 1, column: 9 }, text: "===" }] },
      "if (a == b) go();\n",
      "a.ts",
    );
    expect(view.kind).toBe("patch");
    expect(view.kind === "patch" && view.patch).toContain("+if (a === b) go();");
  });

  it("lists edits it can't place", () => {
    expect(
      fixView({
        kind: "edits",
        edits: [
          { start: { line: 1, column: 7 }, end: { line: 1, column: 9 }, text: "===" },
          { start: { offset: 4 }, end: { offset: 4 }, text: "!" },
          { start: { line: 2, column: 1 }, end: { line: 2, column: 4 }, text: "" },
        ],
      }),
    ).toEqual({ kind: "code", code: 'Replace 1:7–1:9 with "==="\nInsert at offset 4 "!"\nDelete 2:1–2:4' });
  });
});
