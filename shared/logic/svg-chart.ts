// Charts as SVG strings. One renderer for every platform: the web can draw the
// string as DOM SVG, and native Paseo draws it through the plugin Icon, the
// only SVG renderer a plugin can reach there. Icon draws at a square size, so
// `squareSvg` puts a W×H chart at the top of a W×W viewBox and the caller
// clips the box to H.
import { formatNumber } from "./values";
import { niceScale } from "./chartMath";

/**
 * Categorical slots in fixed order (the dataviz reference palette: blue,
 * orange, aqua, yellow, magenta, green, violet, red), light and dark steps.
 * Never cycled: a 9th series reuses nothing and folds into the caller's "Other".
 */
export const SERIES_LIGHT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"] as const;
export const SERIES_DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"] as const;

/** Text, gridline and axis inks, and the surface the chart sits on. */
export interface ChartInks {
  readonly text: string;
  readonly muted: string;
  readonly grid: string;
  readonly axis: string;
  readonly surface: string;
}

export interface LineSeries {
  readonly name: string;
  readonly values: readonly (number | null)[];
  readonly color: string;
}

export interface LineChartInput {
  readonly labels: readonly string[];
  readonly series: readonly LineSeries[];
  readonly width: number;
  readonly height: number;
  readonly inks: ChartInks;
}

const FONT = 11;
/**
 * Rough width of a character at FONT px, for room and collisions: plugins get no text metrics.
 * Measured against iOS's system font, the widest of the platforms (digits ~6.6 px).
 */
const CHAR = 6.8;
/** Least space between two x labels. */
const LABEL_GAP = 10;

export function escapeXml(text: string): string {
  return text.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const n = (value: number) => Number(value.toFixed(2));

/** The x position of each label: spread across the plot, ends on its edges. */
function xPositions(count: number, left: number, right: number): number[] {
  if (count <= 1) return [(left + right) / 2];
  return Array.from({ length: count }, (_, i) => left + ((right - left) * i) / (count - 1));
}

type Anchor = "start" | "middle" | "end";

/** The ends align to the plot's edges so they don't spill past it; the rest are centred. */
export function labelAnchor(index: number, count: number): Anchor {
  if (count === 1) return "middle";
  return index === 0 ? "start" : index === count - 1 ? "end" : "middle";
}

/** Where a label's text runs, given its alignment. */
export function labelExtent(label: string, x: number, anchor: Anchor): [number, number] {
  const width = label.length * CHAR;
  return anchor === "start" ? [x, x + width] : anchor === "end" ? [x - width, x] : [x - width / 2, x + width / 2];
}

/**
 * Which x labels to print so none collide: the smallest even stride (every k-th from the first)
 * whose labels clear each other by LABEL_GAP, and always the last, dropping the one before it
 * when they'd touch. Extents follow each label's alignment, so the left-aligned first and
 * right-aligned last are measured as drawn.
 */
export function shownLabels(labels: readonly string[], xs: readonly number[]): number[] {
  const count = labels.length;
  if (count === 0) return [];
  const extent = (i: number) => labelExtent(labels[i]!, xs[i]!, labelAnchor(i, count));
  const clear = (a: number, b: number) => extent(a)[1] + LABEL_GAP <= extent(b)[0];
  for (let stride = 1; stride <= count; stride++) {
    const shown: number[] = [];
    for (let i = 0; i < count; i += stride) shown.push(i);
    const last = count - 1;
    if (shown[shown.length - 1] !== last) {
      while (shown.length > 0 && !clear(shown[shown.length - 1]!, last)) shown.pop();
      shown.push(last);
    }
    if (shown.every((index, k) => k === 0 || clear(shown[k - 1]!, index))) return shown;
  }
  return [count - 1];
}

/** Where everything sits in a width × height line chart: shared by the drawing and the hover layer. */
export interface LineChartLayout {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly ticks: readonly { readonly value: number; readonly y: number; readonly text: string }[];
  /** A zero line inside the range, when values go negative. */
  readonly zeroY: number | null;
  readonly xs: readonly number[];
  /** Each series' y per label, null where it has no value. */
  readonly ys: readonly (readonly (number | null)[])[];
}

export function lineChartLayout({ labels, series, width, height }: Pick<LineChartInput, "labels" | "series" | "width" | "height">): LineChartLayout {
  const values = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const scale = values.length > 0 ? niceScale(Math.min(...values), Math.max(...values), 4) : niceScale(0, 1, 4);
  const tickText = scale.ticks.map((tick) => formatNumber(tick));
  const left = Math.ceil(Math.max(...tickText.map((t) => t.length)) * CHAR) + 10;
  const right = width - 12;
  const top = 8;
  const bottom = height - 22;
  const y = (v: number) => bottom - ((v - scale.min) / (scale.max - scale.min || 1)) * (bottom - top);
  const xs = xPositions(labels.length, left, right);
  return {
    left,
    right,
    top,
    bottom,
    ticks: scale.ticks.map((value, i) => ({ value, y: y(value), text: tickText[i]! })),
    zeroY: scale.min < 0 && scale.max > 0 ? y(0) : null,
    xs,
    ys: series.map((s) => labels.map((_, i) => (s.values[i] === null || s.values[i] === undefined ? null : y(s.values[i]!)))),
  };
}

/** The label nearest an x position in the chart, for hover and touch. */
export function nearestIndex(layout: LineChartLayout, x: number): number | null {
  if (layout.xs.length === 0) return null;
  let best = 0;
  for (let i = 1; i < layout.xs.length; i++) {
    if (Math.abs(layout.xs[i]! - x) < Math.abs(layout.xs[best]! - x)) best = i;
  }
  return best;
}

/** The chart's elements, drawn in a `width × height` box. */
export function lineChartBody(input: LineChartInput): string {
  const { labels, series, height, inks } = input;
  const layout = lineChartLayout(input);
  const { left, right, bottom, xs, ys } = layout;
  const parts: string[] = [];

  // Recessive grid and its labels; zero, when inside the range, in the axis ink.
  for (const tick of layout.ticks) {
    const ty = n(tick.y);
    const isZero = tick.value === 0 && layout.zeroY !== null;
    parts.push(`<line x1="${left}" x2="${right}" y1="${ty}" y2="${ty}" stroke="${isZero ? inks.axis : inks.grid}" stroke-width="1"/>`);
    parts.push(`<text x="${left - 6}" y="${n(ty + FONT * 0.35)}" font-size="${FONT}" fill="${inks.muted}" text-anchor="end">${escapeXml(tick.text)}</text>`);
  }
  parts.push(`<line x1="${left}" x2="${right}" y1="${n(bottom)}" y2="${n(bottom)}" stroke="${inks.axis}" stroke-width="1"/>`);

  for (const i of shownLabels(labels, xs)) {
    parts.push(`<text x="${n(xs[i]!)}" y="${height - 6}" font-size="${FONT}" fill="${inks.muted}" text-anchor="${labelAnchor(i, labels.length)}">${escapeXml(labels[i]!)}</text>`);
  }

  // Lines: 2px, broken where a value is missing; markers when there are few points.
  const markers = labels.length <= 16;
  series.forEach((s, si) => {
    let d = "";
    let pen = false;
    ys[si]!.forEach((py, i) => {
      if (py === null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${n(xs[i]!)} ${n(py)}`;
      pen = true;
    });
    if (d) parts.push(`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
    if (markers) {
      ys[si]!.forEach((py, i) => {
        if (py === null) return;
        // A ring in the surface colour keeps overlapping markers apart.
        parts.push(`<circle cx="${n(xs[i]!)}" cy="${n(py)}" r="4" fill="${s.color}" stroke="${inks.surface}" stroke-width="2"/>`);
      });
    }
  });
  return parts.join("");
}

/** `body` (drawn in a width × height box) as an SVG of exactly that size, for the web's DOM. */
export function rectSvg(body: string, width: number, height: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(width)}" height="${n(height)}" viewBox="0 0 ${n(width)} ${n(height)}" font-family="-apple-system, system-ui, Roboto, sans-serif">${body}</svg>`;
}

/** `body` (drawn in a width × height box) at the top of a square width × width SVG, for a square-only renderer. */
export function squareSvg(body: string, width: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(width)} ${n(width)}" font-family="-apple-system, system-ui, Roboto, sans-serif">${body}</svg>`;
}

/** sRGB relative luminance of `#rgb`/`#rrggbb`, or null for anything else. */
export function luminance(color: string): number | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())?.[1];
  if (!hex) return null;
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
