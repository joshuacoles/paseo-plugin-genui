import { describe, expect, it } from "vitest";
import { cellNumber, cellText, nextSort, numericColumns, sortedOrder } from "./table-logic";

const isText = (value: unknown) => typeof value === "string" || typeof value === "number" || value === null || value === undefined;

describe("cellNumber", () => {
  it("reads numbers as people write them", () => {
    expect(cellNumber(1234)).toBe(1234);
    expect(cellNumber("1,234")).toBe(1234);
    expect(cellNumber("$12.50")).toBe(12.5);
    expect(cellNumber("45%")).toBe(45);
    expect(cellNumber("−3")).toBe(-3);
    expect(cellNumber("120 ms")).toBe(120);
    expect(cellNumber(".5")).toBe(0.5);
  });

  it("refuses text that only contains a number", () => {
    expect(cellNumber("v2")).toBeNull();
    expect(cellNumber("2026-12-04")).toBeNull();
    expect(cellNumber("12 items left")).toBeNull();
    expect(cellNumber("/login")).toBeNull();
  });
});

describe("numericColumns", () => {
  it("calls a column numeric when every filled cell is a number", () => {
    const rows = [
      ["/login", 42, "310 ms", "—"],
      ["/search", 118, "1,240 ms", "ok"],
      ["/export", null, "9,100 ms", "slow"],
    ];
    expect(numericColumns(rows, 4, isText)).toEqual([false, true, true, false]);
  });

  it("doesn't call a column of components numeric", () => {
    expect(numericColumns([[{ type: "Badge" }], [{ type: "Badge" }]], 1, isText)).toEqual([false]);
  });
});

describe("sorting", () => {
  const rows = [
    ["b", 10],
    ["a", null],
    ["C", 2],
    ["a2", 30],
    ["a10", 2],
  ];

  it("sorts numbers as numbers, blanks last both ways, ties in order", () => {
    expect(sortedOrder(rows, 1, "asc", true, isText)).toEqual([2, 4, 0, 3, 1]);
    expect(sortedOrder(rows, 1, "desc", true, isText)).toEqual([3, 0, 2, 4, 1]);
  });

  it("sorts text naturally and without regard to case", () => {
    expect(sortedOrder(rows, 0, "asc", false, isText).map((i) => rows[i]![0])).toEqual(["a", "a2", "a10", "b", "C"]);
  });

  it("cycles a header: ascending, descending, off; another column starts ascending", () => {
    expect(nextSort(null, 1)).toEqual({ column: 1, direction: "asc" });
    expect(nextSort({ column: 1, direction: "asc" }, 1)).toEqual({ column: 1, direction: "desc" });
    expect(nextSort({ column: 1, direction: "desc" }, 1)).toBeNull();
    expect(nextSort({ column: 1, direction: "desc" }, 2)).toEqual({ column: 2, direction: "asc" });
  });

  it("prints numbers with separators and text as written", () => {
    expect(cellText(88210)).toBe("88,210");
    expect(cellText("1,240 ms")).toBe("1,240 ms");
  });
});
