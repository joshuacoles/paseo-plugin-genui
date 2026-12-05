import { describe, expect, it } from "vitest";
import { sliderTicks, sliderValueAt } from "./fieldLogic";

describe("sliderValueAt", () => {
  it("snaps to the step nearest the tapped point, inside the range", () => {
    expect(sliderValueAt(0.4, 0, 100, 1)).toBe(40);
    expect(sliderValueAt(0.42, 0, 100, 5)).toBe(40);
    expect(sliderValueAt(1.3, 0, 100, 1)).toBe(100);
    expect(sliderValueAt(-0.2, 10, 20, 1)).toBe(10);
    expect(sliderValueAt(0.5, 0, 1, 0.005)).toBe(0.5);
    expect(sliderValueAt(0.1, 0, 1, 0.1)).toBe(0.1);
  });
});

describe("sliderTicks", () => {
  it("labels the true min and max and never repeats one", () => {
    const ticks = sliderTicks(0, 10, 3);
    expect(ticks[0]).toBe(0);
    expect(ticks.at(-1)).toBe(10);
    expect(new Set(ticks).size).toBe(ticks.length);
    expect(sliderTicks(0, 100, 1)).toEqual([0, 25, 50, 75, 100]);
    expect(sliderTicks(0, 2, 1)).toEqual([0, 1, 2]);
  });
});
