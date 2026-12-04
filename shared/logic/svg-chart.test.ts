import { findSvgIconProblem } from "@getpaseo/plugin";
import { describe, expect, it } from "vitest";
import { escapeXml, lineChartBody, luminance, SERIES_LIGHT, shownLabels, squareSvg } from "./svg-chart";

const inks = { text: "#191919", muted: "#666666", grid: "#e7e7e7", axis: "#c2c2c2", surface: "#ffffff" };

function chart(labels: string[], series: { name: string; values: (number | null)[] }[], width = 360, height = 200) {
  const body = lineChartBody({
    labels,
    series: series.map((s, i) => ({ ...s, color: SERIES_LIGHT[i]! })),
    width,
    height,
    inks,
  });
  return squareSvg(body, width);
}

describe("lineChartBody", () => {
  it("is an SVG Paseo's Icon accepts, in a square viewBox", () => {
    const svg = chart(["Jan", "Feb", "Mar"], [{ name: "A", values: [1, 3, 2] }]);
    expect(findSvgIconProblem(svg)).toBeNull();
    expect(svg).toContain('viewBox="0 0 360 360"');
  });

  it("stays under Icon's 64 KiB limit with 500 points and 8 series", () => {
    const labels = Array.from({ length: 500 }, (_, i) => `d${i}`);
    const series = Array.from({ length: 8 }, (_, s) => ({ name: `S${s}`, values: labels.map((_, i) => Math.sin(i / 10 + s) * 100) }));
    expect(findSvgIconProblem(chart(labels, series))).toBeNull();
  });

  it("breaks a line where a value is missing", () => {
    const svg = chart(["a", "b", "c", "d"], [{ name: "A", values: [1, null, 3, 4] }]);
    const d = /<path d="([^"]+)"/.exec(svg)![1]!;
    expect(d.match(/M/g)).toHaveLength(2);
  });

  it("draws zero in the axis ink when values go negative", () => {
    const svg = chart(["a", "b"], [{ name: "A", values: [-4, 12] }]);
    expect(svg).toContain(`stroke="${inks.axis}"`);
    expect(svg).toMatch(/>0<\/text>/);
  });

  it("escapes labels", () => {
    const svg = chart(["<b>", "a&b"], [{ name: "A", values: [1, 2] }]);
    expect(svg).toContain("&lt;b&gt;");
    expect(svg).toContain("a&amp;b");
    expect(findSvgIconProblem(svg)).toBeNull();
  });
});

describe("shownLabels", () => {
  it("shows every label when they fit", () => {
    expect(shownLabels(["Jan", "Feb", "Mar", "Apr"], 300)).toEqual([0, 1, 2, 3]);
  });

  it("thins crowded labels, keeps the last and drops its too-close neighbour", () => {
    const labels = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
    const shown = shownLabels(labels, 300);
    expect(shown[0]).toBe(0);
    expect(shown[shown.length - 1]).toBe(30);
    const spacing = 300 / 30;
    for (let i = 1; i < shown.length; i++) expect((shown[i]! - shown[i - 1]!) * spacing).toBeGreaterThanOrEqual(10 * 6.2);
  });
});

describe("helpers", () => {
  it("escapes XML and reads luminance", () => {
    expect(escapeXml(`"'<>&`)).toBe("&quot;&#39;&lt;&gt;&amp;");
    expect(luminance("#ffffff")).toBeCloseTo(1);
    expect(luminance("#000")).toBe(0);
    expect(luminance("rgb(0,0,0)")).toBeNull();
  });
});
