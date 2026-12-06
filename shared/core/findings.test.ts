import { describe, expect, it } from "vitest";
import {
  fixAllRequest,
  fixThisMessage,
  fixView,
  readFindings,
  selectionMessage,
  severitySummary,
  statusCounts,
  type FindingsReport,
} from "./findings";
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
        { severity: "medium", title: "Verified", status: "verified" },
        { severity: "low", title: "Disputed", status: "rejected" },
        { severity: "low", title: "Handed over", status: "deferred", owner: "shared shell" },
      ]),
    );
    expect(message).toBe(
      [
        "Fix all 2 open findings (1 high, 1 low):",
        "- F1 a.ts:3 high: Still broken",
        "- F5 low: Handed over — deferred to shared shell",
      ].join("\n"),
    );
  });

  it("is null when nothing is left to fix", () => {
    expect(fixAllRequest(report([{ severity: "high", title: "Done", status: "verified" }]))).toBeNull();
  });

  it("reads a bare confirmed as a finding agreed to be real, still to fix", () => {
    const message = fixAllRequest(
      report([
        { id: "X1", severity: "high", title: "Shares an account", status: "confirmed" },
        { id: "X2", severity: "medium", title: "Races a delete", status: "valid" },
        { id: "X3", severity: "medium", title: "Already checked", status: "fix-confirmed" },
      ]),
    );
    expect(message).toBe(
      ["Fix all 2 open findings (1 high, 1 medium):", "- X1 high: Shares an account", "- X2 medium: Races a delete"].join("\n"),
    );
  });

  it("keeps a reviewer's agreement on the open finding", () => {
    const read = report([
      { id: "X1", severity: "high", title: "Real", status: "confirmed" },
      { id: "X2", severity: "low", title: "Doubted", status: "open" },
      { id: "X3", severity: "low", title: "Checked fix", status: "verified" },
    ]);
    expect(read.findings.map((item) => [item.id, item.status, item.agreed])).toEqual([
      ["X1", "open", true],
      ["X2", "open", false],
      ["X3", "verified", false],
    ]);
    expect(statusCounts(read.findings).map((entry) => entry.text)).toEqual(["2 open, 1 confirmed real", "1 verified"]);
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
    expect(fixThisMessage(item!)).toBe("Fix F1: Escape leaves the game paused (input). Suggested fix: Resume on drawer close.");
  });

  it("leaves code fixes out of the message", () => {
    const [item] = report([{ severity: "high", title: "Off by one", file: "a.ts", line: 1, fix: { code: "i <= n" } }]).findings;
    expect(fixThisMessage(item!)).toBe("Fix F1: Off by one at a.ts:1");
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

describe("finding ids", () => {
  it("numbers findings F1, F2… in report order when none has an id", () => {
    const ids = report([{ severity: "low", title: "a" }, { severity: "high", title: "b" }]).findings.map((item) => item.id);
    expect(ids).toEqual(["F1", "F2"]);
  });

  it("keeps the ids it is given, fills the gaps around them and splits duplicates", () => {
    const ids = report([
      { id: "F2", severity: "low", title: "a" },
      { severity: "low", title: "b" },
      { id: "SEC-1", severity: "high", title: "c" },
      { id: "SEC-1", severity: "high", title: "d" },
      { severity: "low", title: "e" },
    ]).findings.map((item) => item.id);
    expect(ids).toEqual(["F2", "F1", "SEC-1", "SEC-1-2", "F3"]);
  });

  it("numbers a review's findings and a tool's report too", () => {
    expect(report({ verdict: "ship", findings: [{ severity: "P2", issue: "x" }] }).findings[0]!.id).toBe("F1");
    expect(report("src/a.ts(3,5): error TS2322: Type 'string' is not assignable to type 'number'.").findings[0]!.id).toBe("F1");
  });
});

describe("selectionMessage", () => {
  it("lists the selected findings by id", () => {
    const { findings, scale } = report([
      { id: "R1", severity: "high", title: "Null deref", file: "a.ts", line: 4 },
      { id: "R2", severity: "low", title: "Typo" },
    ]);
    expect(selectionMessage(findings, scale)).toBe("Selected findings (2):\n- R1 a.ts:4 high: Null deref\n- R2 low: Typo");
    expect(selectionMessage(findings.slice(1), scale)).toBe("Selected finding:\n- R2 low: Typo");
    expect(selectionMessage([], scale)).toBeNull();
  });
});

describe("a written finding's fix", () => {
  const fixOf = (fix: unknown) => report([{ severity: "low", title: "T", fix }]).findings[0]!.fix;

  it("reads text as Markdown, a diff as a patch", () => {
    expect(fixOf("Pass the **payload** too:\n\n- requeue it\n- keep the id")).toEqual({
      kind: "proposal",
      text: "Pass the **payload** too:\n\n- requeue it\n- keep the id",
    });
    expect(fixOf("--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-a\n+b")?.kind).toBe("patch");
  });

  it("takes code, a patch or Markdown spelled out", () => {
    expect(fixOf({ code: "i <= n", language: "ts" })).toEqual({ kind: "code", code: "i <= n", language: "ts" });
    expect(fixOf({ patch: "--- a\n+++ b" })).toEqual({ kind: "patch", patch: "--- a\n+++ b" });
    expect(fixOf({ markdown: "Do *this*" })).toEqual({ kind: "proposal", text: "Do *this*" });
    expect(fixOf("  ")).toBeNull();
  });
});
