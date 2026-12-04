import { findSvgIconProblem } from "@getpaseo/plugin";
import { trendChange } from "./chartMath";
import { describe, expect, it } from "vitest";
import {
  barChart,
  barChartHeight,
  barOrientation,
  escapeXml,
  gaugeBody,
  gaugeHeight,
  inkOn,
  sequentialColor,
  sparklineBody,
  labelAnchor,
  labelExtent,
  lineChart,
  lineChartBody,
  lineChartLayout,
  luminance,
  nearestIndex,
  radarChart,
  radarChartHeight,
  scatterChart,
  rectSvg,
  SERIES_LIGHT,
  shownLabels,
  squareSvg,
} from "./svg-chart";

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
    // One run before the gap (a, single point: no line) and one after it (c–d).
    const paths = [...svg.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]!);
    expect(paths.join("").match(/M/g)).toHaveLength(2);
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
  const spread = (count: number, left: number, right: number) =>
    Array.from({ length: count }, (_, i) => left + ((right - left) * i) / Math.max(1, count - 1));
  const noOverlap = (labels: string[], xs: number[], shown: number[]) => {
    for (let k = 1; k < shown.length; k++) {
      const [a, b] = [shown[k - 1]!, shown[k]!];
      const prev = labelExtent(labels[a]!, xs[a]!, labelAnchor(a, labels.length));
      const next = labelExtent(labels[b]!, xs[b]!, labelAnchor(b, labels.length));
      expect(prev[1] + 10).toBeLessThanOrEqual(next[0]);
    }
  };

  it("shows every label when they fit", () => {
    const labels = ["Jan", "Feb", "Mar", "Apr"];
    expect(shownLabels(labels, spread(4, 40, 340))).toEqual([0, 1, 2, 3]);
  });

  it("keeps the phone's nine ISO dates apart, measuring the edge labels as aligned", () => {
    // The spike's second chart at an iPhone's card width: the first label is left-aligned and the
    // last right-aligned, which is what made 2026-11-01 run into 2026-11-09.
    const labels = ["01", "05", "09", "13", "17", "21", "25", "29"].map((d) => `2026-11-${d}`).concat("2026-12-03");
    const xs = spread(labels.length, 30, 333);
    const shown = shownLabels(labels, xs);
    expect(shown[0]).toBe(0);
    expect(shown[shown.length - 1]).toBe(8);
    noOverlap(labels, xs, shown);
  });

  it("thins a month of days evenly and never overlaps", () => {
    const labels = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
    for (const width of [300, 600, 1200]) {
      const xs = spread(31, 30, width);
      const shown = shownLabels(labels, xs);
      expect(shown[shown.length - 1]).toBe(30);
      noOverlap(labels, xs, shown);
    }
  });
});

describe("lineChartLayout and nearestIndex", () => {
  it("puts a zero line in range and finds the nearest label to a pointer", () => {
    const layout = lineChartLayout({
      labels: ["a", "b", "c"],
      series: [{ name: "A", values: [-4, null, 12], color: "#000" }],
      width: 300,
      height: 200,
    });
    expect(layout.zeroY).not.toBeNull();
    expect(layout.ys[0]![1]).toBeNull();
    expect(nearestIndex(layout, layout.xs[2]! - 3)).toBe(2);
    expect(nearestIndex(layout, -100)).toBe(0);
  });

  it("is a web SVG at the true size", () => {
    expect(rectSvg("", 640, 200)).toContain('viewBox="0 0 640 200"');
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

describe("area and stacked area", () => {
  const series = [
    { name: "Images", values: [12, 15, null], color: "#111111" },
    { name: "Logs", values: [4, 5, 6], color: "#222222" },
  ];
  const base = { labels: ["Jan", "Feb", "Mar"], series, width: 300, height: 200, inks };

  it("stacks each series on the one below, a missing value counting as zero", () => {
    const layout = lineChartLayout({ ...base, stacked: true });
    // Logs sits on Images: its base is Images' top, and in Mar (Images missing) it starts from zero.
    expect(layout.lows![1]![0]).toBeCloseTo(layout.ys[0]![0]!);
    expect(layout.lows![1]![2]).toBeCloseTo(layout.lows![0]![2]!);
  });

  it("reads out each series, the total, and the stack tops", () => {
    const readout = lineChart({ ...base, stacked: true, area: true, format: (v) => `${v} GB` }).hit(150, 100)!;
    expect(readout.title).toBe("Feb");
    expect(readout.rows).toEqual([
      { color: "#111111", name: "Images", value: "15 GB" },
      { color: "#222222", name: "Logs", value: "5 GB" },
      { color: "", name: "Total", value: "20 GB" },
    ]);
    expect(readout.points).toHaveLength(2);
    expect(readout.crosshair).toBeTruthy();
  });

  it("fills a single area from zero, under its line, and is a valid Icon SVG", () => {
    const render = lineChart({ ...base, series: [{ name: "Net", values: [3, -2, 4], color: "#111111" }], area: true });
    expect(render.body).toContain('fill-opacity="0.18"');
    expect(render.body).toContain('stroke="#111111"');
    expect(findSvgIconProblem(squareSvg(render.body, 300))).toBeNull();
  });
});

describe("bar charts", () => {
  const q = ["Q1", "Q2", "Q3"];
  const one = (values: (number | null)[]) => [{ name: "A", values, color: "#111111" }];

  it("draws a negative column below the zero line, and rounds only its far end", () => {
    const render = barChart({ labels: q, series: one([5, -5, 0]), width: 300, height: 200, inks, orientation: "vertical" });
    const bars = [...render.body.matchAll(/<path d="M([\d.]+) ([\d.]+)V([\d.]+)/g)].map((m) => ({ y1: Number(m[2]), y2: Number(m[3]) }));
    expect(bars).toHaveLength(2); // the zero value draws nothing
    const zeroY = Number(/<line x1="[\d.]+" x2="[\d.]+" y1="([\d.]+)" y2="\1" stroke="#c2c2c2"/.exec(render.body.split("<path")[0]!)![1]);
    expect(bars[0]!.y1).toBeCloseTo(zeroY, 0); // positive: base on zero, rounded top above it
    expect(bars[1]!.y1).toBeCloseTo(zeroY, 0); // negative: base on zero, rounded bottom below it
    expect(bars[1]!.y2).toBeGreaterThan(zeroY);
    expect(findSvgIconProblem(squareSvg(render.body, 300))).toBeNull();
  });

  it("turns horizontal when the category names don't fit under columns", () => {
    expect(barOrientation(["Q1", "Q2", "Q3"], 360)).toBe("vertical");
    expect(barOrientation(["Visited pricing page", "Started a trial", "Activated workspace", "Paid"], 360)).toBe("horizontal");
    expect(barChartHeight(["a long category name", "another long one"], 1, false, 200)).toBe(2 * 26 + 30);
  });

  it("reads out the category under the pointer with a band, and a total when stacked", () => {
    const series = [
      { name: "Web", values: [5, 8, 6], color: "#111111" },
      { name: "Mobile", values: [3, -2, null], color: "#222222" },
    ];
    const readout = barChart({ labels: q, series, width: 300, height: 200, inks, stacked: true, orientation: "vertical" }).hit(150, 50)!;
    expect(readout.title).toBe("Q2");
    expect(readout.rows.map((r) => r.value)).toEqual(["8", "-2", "6"]);
    expect(readout.band).toBeTruthy();
  });
});

describe("scatter and radar", () => {
  const two = [
    { name: "API", values: [110, 140, 300], color: "#111111" },
    { name: "Edge", values: [60, 75, null], color: "#222222" },
  ];

  it("places scatter dots by their numeric x, and reads out the nearest one within reach", () => {
    const render = scatterChart({ labels: ["12", "25", "90"], series: two, width: 400, height: 200, inks, format: (v) => `${v} ms` });
    expect(render.body.match(/<circle/g)).toHaveLength(5);
    const dot = [...render.body.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)"/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
    const readout = render.hit(dot[0]![0] + 5, dot[0]![1] - 5)!;
    expect(readout.title).toMatch(/^x = /);
    expect(readout.rows).toHaveLength(1);
    expect(render.hit(-500, -500)).toBeNull();
    expect(findSvgIconProblem(squareSvg(render.body, 400))).toBeNull();
  });

  it("spaces non-numeric scatter labels as categories", () => {
    const render = scatterChart({ labels: ["small", "medium", "large"], series: two, width: 400, height: 200, inks });
    expect(render.body).toContain(">medium</text>");
  });

  it("reads out the radar spoke nearest the pointer's angle", () => {
    const labels = ["Battery", "Display", "Performance", "Weight"];
    const series = [{ name: "Air", values: [9, 8, 7, 9], color: "#111111" }];
    const height = radarChartHeight(labels, 360);
    const render = radarChart({ labels, series, width: 360, height, inks });
    // Straight up is the first spoke; to the right of the centre, the second.
    expect(render.hit(180, 10)!.title).toBe("Battery");
    expect(render.hit(350, height / 2)!.title).toBe("Display");
    expect(findSvgIconProblem(squareSvg(render.body, 360))).toBeNull();
  });

  it("doesn't cut a radar name above or below the circle", () => {
    const labels = ["Battery life", "Display quality", "Performance", "Weight", "Ports", "Price"];
    const render = radarChart({ labels, series: [{ name: "A", values: [1, 2, 3, 4, 5, 6], color: "#111111" }], width: 330, height: radarChartHeight(labels, 330), inks });
    expect(render.body).toContain(">Battery life</text>");
  });
});

describe("small charts and the sequential scale", () => {
  it("steps one hue from the surface, never all the way to the surface", () => {
    expect(sequentialColor("#ffffff", "#257de0", 1)).toBe("#257de0");
    expect(sequentialColor("#ffffff", "#257de0", 0)).not.toBe("#ffffff");
    expect(sequentialColor("rgb(0,0,0)", "#257de0", 0.5)).toBe("#257de0");
  });

  it("puts the dark ink on light cells and the light ink on dark ones", () => {
    expect(inkOn("#e8f1fc", "#191919", "#ffffff")).toBe("#191919");
    expect(inkOn("#257de0", "#191919", "#ffffff")).toBe("#ffffff");
  });

  it("draws a sparkline and a gauge Icon accepts, the gauge clamped to its range", () => {
    expect(findSvgIconProblem(squareSvg(sparklineBody([1, 3, 2], 80, 24, "#111111", "#ffffff"), 80))).toBeNull();
    const over = gaugeBody({ value: 140, min: 0, max: 100, width: 200, color: "#0aac23", inks });
    expect(findSvgIconProblem(squareSvg(over, 200))).toBeNull();
    expect(over).toContain(">140</text>");
    // Past the max the value arc is the whole track: both arcs end at the same point.
    const ends = [...over.matchAll(/A[\d.]+ [\d.]+ 0 0 1 ([\d.]+ [\d.]+)"/g)].map((m) => m[1]);
    expect(ends[0]).toBe(ends[1]);
    expect(gaugeHeight(200)).toBe(122);
  });
});

describe("units on the small charts", () => {
  it("prints a gauge's value and both ends with its unit, shrinking a long value to fit", () => {
    const format = (v: number) => `${v} ms`;
    const body = gaugeBody({ value: 340, min: 200, max: 1000, width: 200, color: "#0aac23", inks, format });
    expect(body).toContain(">340 ms</text>");
    expect(body).toContain(">200 ms</text>");
    expect(body).toContain(">1000 ms</text>");
    const long = gaugeBody({ value: 12480, min: 0, max: 20000, width: 200, color: "#0aac23", inks, format: (v) => `${v} req/s` });
    const size = (svg: string) => Number(/font-size="(\d+)" font-weight="700"/.exec(svg)![1]);
    expect(size(long)).toBeLessThan(size(body));
  });

  it("says which way a sparkline went and by how much", () => {
    expect(trendChange([3, 5, 16])).toEqual({ direction: "up", percent: 433 });
    expect(trendChange([16, 4])).toEqual({ direction: "down", percent: 75 });
    expect(trendChange([0, 4])).toEqual({ direction: "up", percent: null });
    expect(trendChange([4, 4])).toEqual({ direction: "flat", percent: 0 });
    expect(trendChange([4])).toBeNull();
  });
});
