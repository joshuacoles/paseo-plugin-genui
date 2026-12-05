import { describe, expect, it } from "vitest";
import { isCssColor } from "./choose-logic";

describe("isCssColor", () => {
  it("takes colours as CSS writes them", () => {
    for (const color of ["#fff", "#ffff", "#12a4b6", "#12a4b6cc", "rgb(255, 0, 0)", "rgba(0 0 0 / 50%)", "hsl(200 50% 40%)", "oklch(0.7 0.1 200)", "teal"]) {
      expect(isCssColor(color), color).toBe(true);
    }
  });

  it("refuses what isn't one", () => {
    for (const color of ["#12345", "#1234567", "rgb", "rgb(", "red; background: x", "12"]) {
      expect(isCssColor(color), color).toBe(false);
    }
  });
});
