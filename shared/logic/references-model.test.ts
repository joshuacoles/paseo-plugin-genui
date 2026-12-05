import { describe, expect, it } from "vitest";
import { containRect } from "./references-model";

describe("containRect", () => {
  it("letterboxes a wide image top and bottom, a tall one left and right", () => {
    expect(containRect({ width: 400, height: 200 }, { width: 800, height: 200 })).toEqual({ left: 0, top: 50, width: 400, height: 100 });
    expect(containRect({ width: 400, height: 200 }, { width: 100, height: 200 })).toEqual({ left: 150, top: 0, width: 100, height: 200 });
  });

  it("fills the frame before sizes are known", () => {
    expect(containRect({ width: 300, height: 220 }, { width: 0, height: 0 })).toEqual({ left: 0, top: 0, width: 300, height: 220 });
  });
});
