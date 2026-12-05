import { describe, expect, it } from "vitest";
import { diffLineKinds, stepStatus } from "./content-model";

describe("diffLineKinds", () => {
  it("reads ---/+++ as headers only before the first hunk", () => {
    const patch = ["--- a/q.sql", "+++ b/q.sql", "@@ -1,3 +1,3 @@", " select 1;", "--- old comment", "+++i;", "-x", "+y"];
    expect(diffLineKinds(patch)).toEqual(["header", "header", "hunk", "context", "removed", "added", "removed", "added"]);
  });

  it("starts over at the next file", () => {
    expect(diffLineKinds(["@@ -1 +1 @@", "+a", "diff --git a/b b/b", "--- a/b", "+++ b/b"])).toEqual(["hunk", "added", "header", "header", "header"]);
  });
});

describe("stepStatus", () => {
  it("reads the ways people write a status", () => {
    expect(["Done", "in_progress", "Active", "failed", "todo"].map(stepStatus)).toEqual(["done", "current", "current", "blocked", "pending"]);
  });
});
