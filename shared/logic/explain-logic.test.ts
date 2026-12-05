import { describe, expect, it } from "vitest";
import { firstWeekday, monthWeeks, weekdayLabels } from "./explain-logic";

describe("weekdayLabels", () => {
  it("heads the columns from the week's first day", () => {
    expect(weekdayLabels(0, "en-US")).toEqual(["S", "M", "T", "W", "T", "F", "S"]);
    expect(weekdayLabels(1, "en-GB")).toEqual(["M", "T", "W", "T", "F", "S", "S"]);
  });
});

describe("a month grid in the locale's week", () => {
  it("puts Tuesday 1 December 2026 under Tuesday whichever day starts the week", () => {
    expect(firstWeekday("en-US")).toBe(0);
    expect(firstWeekday("en-GB")).toBe(1);
    expect(monthWeeks({ year: 2026, month: 12 }, 0)[0]!.indexOf(1)).toBe(2);
    expect(monthWeeks({ year: 2026, month: 12 }, 1)[0]!.indexOf(1)).toBe(1);
  });
});
