// Charts as SVG strings. One renderer for every platform: the web can draw the
// string as DOM SVG, and native Paseo draws it through the plugin Icon, the
// only SVG renderer a plugin can reach there. Icon draws at a square size, so
// `squareSvg` puts a W×H chart at the top of a W×W viewBox and the caller
// clips the box to H.
import { formatNumber } from "./values";
import { dialPoint, nearestPoint, niceScale, numericValue, radarPoint, scatterPoints, stackSeries } from "./chartMath";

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

/** A value as the chart prints it (with its unit). */
export type Format = (value: number) => string;

/** One series' line in a read-out. An empty colour draws no swatch (a total). */
export interface ReadoutRow {
  readonly color: string;
  readonly name: string;
  readonly value: string;
}

/** What the read-out layer draws for a pointer or a finger at one place in the chart. */
export interface Readout {
  readonly title: string;
  readonly rows: readonly ReadoutRow[];
  /** The x the tooltip sits beside (on whichever side has room). */
  readonly anchorX: number;
  readonly crosshair?: { readonly x: number; readonly top: number; readonly bottom: number } | null;
  /** A highlighted band, for bars. */
  readonly band?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null;
  /** The marks under the pointer, ringed. */
  readonly points: readonly { readonly x: number; readonly y: number; readonly color: string }[];
}

/** A chart drawn at a size: its SVG elements, and what sits under a point in it. */
export interface ChartRender {
  readonly body: string;
  hit(x: number, y: number): Readout | null;
}

const defaultFormat: Format = (value) => formatNumber(value);

/** Where everything sits in a width × height line or area chart: shared by the drawing and the read-out. */
export interface LineChartLayout {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly ticks: readonly { readonly value: number; readonly y: number; readonly text: string }[];
  /** A zero line inside the range, when values go negative. */
  readonly zeroY: number | null;
  readonly xs: readonly number[];
  /** Each series' y per label (its stack's top when stacked), null where it has no value. */
  readonly ys: readonly (readonly (number | null)[])[];
  /** Where each series' fill ends below, per label: its stack's base when stacked, the baseline for an area; null for lines. */
  readonly lows: readonly (readonly (number | null)[])[] | null;
}

export interface CartesianOptions {
  /** Fill under each line, down to zero (or the bottom of the range). */
  readonly area?: boolean;
  /** Pile the series up: positives from zero up, negatives down. A missing value counts as zero. */
  readonly stacked?: boolean;
}

export function lineChartLayout(
  input: Pick<LineChartInput, "labels" | "series" | "width" | "height"> & CartesianOptions,
): LineChartLayout {
  const { labels, series, width, height } = input;
  const stacked = input.stacked === true;
  const filled = stacked || input.area === true;
  const stacks = stacked ? stackSeries(series.map((s) => labels.map((_, i) => s.values[i] ?? 0))) : null;
  const domain = stacks
    ? stacks.flatMap((row) => row.flatMap((segment) => (segment ? [segment.from, segment.to] : [])))
    : series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const scale = domain.length > 0 ? niceScale(Math.min(...domain), Math.max(...domain), 4, filled) : niceScale(0, 1, 4, filled);
  const tickText = scale.ticks.map((tick) => formatNumber(tick));
  const left = Math.ceil(Math.max(...tickText.map((t) => t.length)) * CHAR) + 10;
  const right = width - 12;
  const top = 8;
  const bottom = height - 22;
  const y = (v: number) => bottom - ((v - scale.min) / (scale.max - scale.min || 1)) * (bottom - top);
  const baseline = y(scale.min <= 0 && scale.max >= 0 ? 0 : scale.min);
  const valueAt = (s: LineSeries, i: number) => (s.values[i] === null || s.values[i] === undefined ? null : s.values[i]!);
  return {
    left,
    right,
    top,
    bottom,
    ticks: scale.ticks.map((value, i) => ({ value, y: y(value), text: tickText[i]! })),
    zeroY: scale.min < 0 && scale.max > 0 ? y(0) : null,
    xs: xPositions(labels.length, left, right),
    ys: series.map((s, si) =>
      labels.map((_, i) => {
        if (stacks) return stacks[si]![i] ? y(stacks[si]![i]!.to) : null;
        const v = valueAt(s, i);
        return v === null ? null : y(v);
      }),
    ),
    lows: !filled
      ? null
      : series.map((s, si) =>
          labels.map((_, i) => {
            if (stacks) return stacks[si]![i] ? y(stacks[si]![i]!.from) : null;
            return valueAt(s, i) === null ? null : baseline;
          }),
        ),
  };
}

/** The label nearest an x position in the chart, for hover and touch. */
export function nearestIndex(layout: Pick<LineChartLayout, "xs">, x: number): number | null {
  if (layout.xs.length === 0) return null;
  let best = 0;
  for (let i = 1; i < layout.xs.length; i++) {
    if (Math.abs(layout.xs[i]! - x) < Math.abs(layout.xs[best]! - x)) best = i;
  }
  return best;
}

/** The recessive grid: gridlines with their values, zero in the axis ink, and the bottom axis. */
function gridElements(layout: Pick<LineChartLayout, "ticks" | "zeroY" | "left" | "right" | "bottom">, inks: ChartInks): string[] {
  const parts: string[] = [];
  for (const tick of layout.ticks) {
    const ty = n(tick.y);
    const isZero = tick.value === 0 && layout.zeroY !== null;
    parts.push(`<line x1="${layout.left}" x2="${layout.right}" y1="${ty}" y2="${ty}" stroke="${isZero ? inks.axis : inks.grid}" stroke-width="1"/>`);
    parts.push(`<text x="${layout.left - 6}" y="${n(ty + FONT * 0.35)}" font-size="${FONT}" fill="${inks.muted}" text-anchor="end">${escapeXml(tick.text)}</text>`);
  }
  parts.push(`<line x1="${layout.left}" x2="${layout.right}" y1="${n(layout.bottom)}" y2="${n(layout.bottom)}" stroke="${inks.axis}" stroke-width="1"/>`);
  return parts;
}

/** The x labels that fit, the ends aligned to the plot's edges. */
function xLabelElements(labels: readonly string[], xs: readonly number[], height: number, inks: ChartInks): string[] {
  return shownLabels(labels, xs).map(
    (i) =>
      `<text x="${n(xs[i]!)}" y="${height - 6}" font-size="${FONT}" fill="${inks.muted}" text-anchor="${labelAnchor(i, labels.length)}">${escapeXml(labels[i]!)}</text>`,
  );
}

/** Runs of consecutive labels where both edges have a value, for lines and fills broken at gaps. */
function runs(tops: readonly (number | null)[], lows: readonly (number | null)[] | null): number[][] {
  const out: number[][] = [];
  let run: number[] = [];
  tops.forEach((top, i) => {
    if (top === null || (lows !== null && lows[i] === null)) {
      if (run.length > 0) out.push(run);
      run = [];
    } else run.push(i);
  });
  if (run.length > 0) out.push(run);
  return out;
}

/**
 * A line chart, or an area chart with `area`, stacked with `stacked`: 2px lines broken at gaps,
 * fills under them, markers ringed in the surface colour when there are few points. Stacked
 * layers are separated by a 2px surface line along each one's top.
 */
export function lineChart(input: LineChartInput & CartesianOptions & { readonly format?: Format }): ChartRender {
  const { labels, series, height, inks } = input;
  const format = input.format ?? defaultFormat;
  const stacked = input.stacked === true;
  const layout = lineChartLayout(input);
  const { xs, ys, lows } = layout;
  const parts = gridElements(layout, inks);
  parts.push(...xLabelElements(labels, xs, height, inks));

  const path = (indices: readonly number[], at: (i: number) => number) =>
    indices.map((i, k) => `${k === 0 ? "M" : "L"}${n(xs[i]!)} ${n(at(i))}`).join("");

  if (lows !== null) {
    series.forEach((s, si) => {
      for (const run of runs(ys[si]!, lows[si]!)) {
        if (run.length < 2) continue;
        const upper = path(run, (i) => ys[si]![i]!);
        const lower = [...run].reverse().map((i) => `L${n(xs[i]!)} ${n(lows[si]![i]!)}`).join("");
        parts.push(`<path d="${upper}${lower}Z" fill="${s.color}" fill-opacity="${stacked ? 0.85 : 0.18}" stroke="none"/>`);
        // A surface-coloured edge parts stacked layers; a single area keeps its coloured line.
        if (stacked) parts.push(`<path d="${upper}" fill="none" stroke="${inks.surface}" stroke-width="2" stroke-linejoin="round"/>`);
      }
    });
  }
  if (!stacked) {
    const markers = labels.length <= 16;
    series.forEach((s, si) => {
      for (const run of runs(ys[si]!, null)) {
        parts.push(`<path d="${path(run, (i) => ys[si]![i]!)}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
      }
      if (!markers) return;
      ys[si]!.forEach((py, i) => {
        if (py === null) return;
        parts.push(`<circle cx="${n(xs[i]!)}" cy="${n(py)}" r="4" fill="${s.color}" stroke="${inks.surface}" stroke-width="2"/>`);
      });
    });
  }

  return {
    body: parts.join(""),
    hit(x) {
      const i = nearestIndex(layout, x);
      if (i === null) return null;
      const rows: ReadoutRow[] = series.map((s) => {
        const v = s.values[i];
        return { color: s.color, name: s.name, value: v === null || v === undefined ? "—" : format(v) };
      });
      if (stacked && series.length > 1) {
        const total = series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0);
        rows.push({ color: "", name: "Total", value: format(total) });
      }
      return {
        title: labels[i] ?? "",
        rows,
        anchorX: xs[i]!,
        crosshair: { x: xs[i]!, top: layout.top, bottom: layout.bottom },
        points: series.flatMap((s, si) => (ys[si]![i] === null ? [] : [{ x: xs[i]!, y: ys[si]![i]!, color: s.color }])),
      };
    },
  };
}

/** The line chart's elements, drawn in a `width × height` box. */
export function lineChartBody(input: LineChartInput): string {
  return lineChart(input).body;
}

// ── Bars ─────────────────────────────────────────────────────────────────────

/** Bars run up from the x axis, or across from the y axis when the category names don't all fit below. */
export type BarOrientation = "vertical" | "horizontal";

/** Height of one category's row in a horizontal bar chart, by the number of series side by side. */
function barRowHeight(seriesCount: number, stacked: boolean): number {
  return stacked || seriesCount <= 1 ? 26 : Math.min(48, 10 * seriesCount + 12);
}

const BAR_LEFT_FALLBACK = 40;

/**
 * Vertical when every category name fits under its column at this width (with the room the value
 * axis takes), horizontal otherwise.
 */
export function barOrientation(labels: readonly string[], width: number): BarOrientation {
  if (labels.length === 0) return "vertical";
  const plotWidth = width - BAR_LEFT_FALLBACK - 12;
  const band = plotWidth / labels.length;
  const widest = Math.max(...labels.map((label) => label.length)) * CHAR;
  return widest + LABEL_GAP <= band ? "vertical" : "horizontal";
}

/** The height a bar chart wants at a width: the line chart's for columns, a row per category for bars. */
export function barChartHeight(labels: readonly string[], seriesCount: number, stacked: boolean, width: number): number {
  if (barOrientation(labels, width) === "vertical") return Math.round(Math.min(320, Math.max(200, width * 0.4)));
  return labels.length * barRowHeight(seriesCount, stacked) + 30;
}

/**
 * A bar, its far end (away from zero) rounded by up to 4px. `end` says which side is far: the
 * bar's base stays square against the baseline.
 */
function roundedBar(x: number, y: number, w: number, h: number, end: "top" | "bottom" | "left" | "right" | null, fill: string): string {
  if (w <= 0 || h <= 0) return "";
  const r = end === null ? 0 : Math.min(4, (end === "top" || end === "bottom" ? w : h) / 2, end === "top" || end === "bottom" ? h : w);
  if (r <= 0) return `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}"/>`;
  const [x2, y2] = [x + w, y + h];
  const d =
    end === "top"
      ? `M${n(x)} ${n(y2)}V${n(y + r)}Q${n(x)} ${n(y)} ${n(x + r)} ${n(y)}H${n(x2 - r)}Q${n(x2)} ${n(y)} ${n(x2)} ${n(y + r)}V${n(y2)}Z`
      : end === "bottom"
        ? `M${n(x)} ${n(y)}V${n(y2 - r)}Q${n(x)} ${n(y2)} ${n(x + r)} ${n(y2)}H${n(x2 - r)}Q${n(x2)} ${n(y2)} ${n(x2)} ${n(y2 - r)}V${n(y)}Z`
        : end === "right"
          ? `M${n(x)} ${n(y)}H${n(x2 - r)}Q${n(x2)} ${n(y)} ${n(x2)} ${n(y + r)}V${n(y2 - r)}Q${n(x2)} ${n(y2)} ${n(x2 - r)} ${n(y2)}H${n(x)}Z`
          : `M${n(x2)} ${n(y)}H${n(x + r)}Q${n(x)} ${n(y)} ${n(x)} ${n(y + r)}V${n(y2 - r)}Q${n(x)} ${n(y2)} ${n(x + r)} ${n(y2)}H${n(x2)}Z`;
  return `<path d="${d}" fill="${fill}"/>`;
}

/** A label cut to fit `room` px, with an ellipsis. */
function fitLabel(label: string, room: number): string {
  const chars = Math.max(1, Math.floor(room / CHAR));
  return label.length <= chars ? label : `${label.slice(0, Math.max(1, chars - 1))}…`;
}

/**
 * A bar chart: columns up from zero (negatives down) when the category names fit below them,
 * horizontal bars otherwise. Series sit side by side 2px apart, or stack with `stacked`
 * (positives up, negatives down, a 2px surface gap between pieces). Each bar's far end is rounded.
 */
export function barChart(
  input: LineChartInput & { readonly stacked?: boolean; readonly format?: Format; readonly orientation?: BarOrientation },
): ChartRender {
  const { labels, series, width, height, inks } = input;
  const format = input.format ?? defaultFormat;
  const stacked = input.stacked === true;
  const orientation = input.orientation ?? barOrientation(labels, width);
  const vertical = orientation === "vertical";
  const count = labels.length;
  const stacks = stacked ? stackSeries(series.map((s) => labels.map((_, i) => s.values[i] ?? null))) : null;
  const domain = stacks
    ? stacks.flatMap((row) => row.flatMap((segment) => (segment ? [segment.from, segment.to] : [])))
    : series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const scale = domain.length > 0 ? niceScale(Math.min(...domain), Math.max(...domain), 4, true) : niceScale(0, 1, 4, true);
  const tickText = scale.ticks.map((tick) => formatNumber(tick));
  const parts: string[] = [];

  // The value axis runs up (vertical) or across (horizontal); categories take the other axis.
  const labelRoom = vertical ? 0 : Math.min(width * 0.38, Math.max(...labels.map((l) => l.length)) * CHAR + 8);
  const left = vertical ? Math.ceil(Math.max(...tickText.map((t) => t.length)) * CHAR) + 10 : labelRoom + 8;
  const right = width - (vertical ? 12 : 16);
  const top = 8;
  const bottom = height - 22;
  const span = scale.max - scale.min || 1;
  const valueAt = (v: number) =>
    vertical ? bottom - ((v - scale.min) / span) * (bottom - top) : left + ((v - scale.min) / span) * (right - left);
  const zero = valueAt(0);
  const bandSize = (vertical ? right - left : bottom - top) / Math.max(1, count);
  const bandStart = (i: number) => (vertical ? left : top) + bandSize * i;
  // Bars fill 70% of their band; side-by-side bars split it with 2px between.
  const inner = bandSize * (stacked || series.length <= 1 ? 0.62 : 0.78);
  const each = stacked ? inner : Math.max(1, (inner - 2 * (series.length - 1)) / Math.max(1, series.length));

  // Value gridlines and their numbers; zero in the axis ink.
  scale.ticks.forEach((tick, i) => {
    const at = n(valueAt(tick));
    const stroke = tick === 0 ? inks.axis : inks.grid;
    if (vertical) {
      parts.push(`<line x1="${left}" x2="${right}" y1="${at}" y2="${at}" stroke="${stroke}" stroke-width="1"/>`);
      parts.push(`<text x="${left - 6}" y="${n(at + FONT * 0.35)}" font-size="${FONT}" fill="${inks.muted}" text-anchor="end">${escapeXml(tickText[i]!)}</text>`);
    } else {
      parts.push(`<line x1="${at}" x2="${at}" y1="${top}" y2="${n(bottom)}" stroke="${stroke}" stroke-width="1"/>`);
      const anchor = i === 0 ? "start" : i === scale.ticks.length - 1 ? "end" : "middle";
      parts.push(`<text x="${at}" y="${height - 6}" font-size="${FONT}" fill="${inks.muted}" text-anchor="${anchor}">${escapeXml(tickText[i]!)}</text>`);
    }
  });

  // Category names: under the columns, or left of the bars.
  if (vertical) {
    const centres = labels.map((_, i) => bandStart(i) + bandSize / 2);
    for (const i of shownLabels(labels, centres)) {
      parts.push(`<text x="${n(centres[i]!)}" y="${height - 6}" font-size="${FONT}" fill="${inks.muted}" text-anchor="middle">${escapeXml(labels[i]!)}</text>`);
    }
  } else {
    labels.forEach((label, i) => {
      const cy = bandStart(i) + bandSize / 2;
      parts.push(`<text x="${n(labelRoom)}" y="${n(cy + FONT * 0.35)}" font-size="${FONT}" fill="${inks.muted}" text-anchor="end">${escapeXml(fitLabel(label, labelRoom))}</text>`);
    });
  }

  // The bars. `from`/`to` are data values; the far end (away from zero) is rounded.
  const bar = (i: number, slot: number, from: number, to: number, roundEnd: boolean, gapStart: boolean, gapEnd: boolean, color: string) => {
    const offset = (bandSize - inner) / 2 + slot * (each + 2);
    let a = valueAt(from);
    let b = valueAt(to);
    const up = to >= from;
    // A 2px surface gap where stacked pieces meet: each side gives 1px.
    const inset = (gap: boolean) => (gap ? 1 : 0);
    if (vertical) {
      // In screen space, up means smaller y.
      [a, b] = up ? [a - inset(gapStart), b + inset(gapEnd)] : [a + inset(gapStart), b - inset(gapEnd)];
      const y = Math.min(a, b);
      return roundedBar(bandStart(i) + offset, y, each, Math.abs(b - a), roundEnd ? (up ? "top" : "bottom") : null, color);
    }
    [a, b] = up ? [a + inset(gapStart), b - inset(gapEnd)] : [a - inset(gapStart), b + inset(gapEnd)];
    return roundedBar(Math.min(a, b), bandStart(i) + offset, Math.abs(b - a), each, roundEnd ? (up ? "right" : "left") : null, color);
  };
  series.forEach((s, si) => {
    labels.forEach((_, i) => {
      if (stacks) {
        const segment = stacks[si]![i];
        if (!segment || segment.from === segment.to) return;
        parts.push(bar(i, 0, segment.from, segment.to, segment.outer, segment.from !== 0, !segment.outer, s.color));
      } else {
        const v = s.values[i];
        if (v === null || v === undefined || v === 0) return;
        parts.push(bar(i, si, 0, v, true, false, false, s.color));
      }
    });
  });
  // The baseline at zero, over the bars' square ends.
  parts.push(
    vertical
      ? `<line x1="${left}" x2="${right}" y1="${n(zero)}" y2="${n(zero)}" stroke="${inks.axis}" stroke-width="1"/>`
      : `<line x1="${n(zero)}" x2="${n(zero)}" y1="${top}" y2="${n(bottom)}" stroke="${inks.axis}" stroke-width="1"/>`,
  );

  return {
    body: parts.join(""),
    hit(x, y) {
      if (count === 0) return null;
      const along = vertical ? x : y;
      const i = Math.min(count - 1, Math.max(0, Math.floor((along - (vertical ? left : top)) / bandSize)));
      const rows: ReadoutRow[] = series.map((s) => {
        const v = s.values[i];
        return { color: s.color, name: s.name, value: v === null || v === undefined ? "—" : format(v) };
      });
      if (stacked && series.length > 1) {
        rows.push({ color: "", name: "Total", value: format(series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0)) });
      }
      const start = bandStart(i);
      return {
        title: labels[i] ?? "",
        rows,
        anchorX: vertical ? start + bandSize / 2 : Math.min(right, Math.max(left, x)),
        band: vertical
          ? { x: start, y: top, width: bandSize, height: bottom - top }
          : { x: left, y: start, width: right - left, height: bandSize },
        points: [],
      };
    },
  };
}

// ── Scatter ──────────────────────────────────────────────────────────────────

/** How near (px) a pointer has to be to a point to read it out: bigger than the mark, as touch needs. */
const HIT_RADIUS = 24;

/**
 * A scatter chart: the labels are the x values (numbers), each series a set of dots. When the
 * labels aren't all numbers they become evenly spaced categories. Both axes get readable scales
 * and recessive gridlines; the read-out picks the nearest dot within HIT_RADIUS.
 */
export function scatterChart(input: LineChartInput & { readonly format?: Format }): ChartRender {
  const { labels, series, width, height, inks } = input;
  const format = input.format ?? defaultFormat;
  const numeric = labels.map((label) => numericValue(label));
  const categorical = labels.length > 0 && numeric.some((x) => x === null);
  const xValues = categorical ? labels.map((_, i) => i) : (numeric as number[]);
  const yValues = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const yScale = yValues.length > 0 ? niceScale(Math.min(...yValues), Math.max(...yValues), 4) : niceScale(0, 1, 4);
  const xScale = xValues.length > 0 ? niceScale(Math.min(...xValues), Math.max(...xValues), 5) : niceScale(0, 1, 5);
  const yText = yScale.ticks.map((t) => formatNumber(t));
  const left = Math.ceil(Math.max(...yText.map((t) => t.length)) * CHAR) + 10;
  const right = width - 16;
  const top = 10;
  const bottom = height - 22;
  const px = (x: number) =>
    categorical
      ? left + ((right - left) * (x + 0.5)) / Math.max(1, labels.length)
      : left + ((x - xScale.min) / (xScale.max - xScale.min || 1)) * (right - left);
  const py = (y: number) => bottom - ((y - yScale.min) / (yScale.max - yScale.min || 1)) * (bottom - top);
  const parts = gridElements(
    { ticks: yScale.ticks.map((value, i) => ({ value, y: py(value), text: yText[i]! })), zeroY: yScale.min < 0 && yScale.max > 0 ? py(0) : null, left, right, bottom },
    inks,
  );
  if (categorical) {
    const centres = labels.map((_, i) => px(i));
    for (const i of shownLabels(labels, centres)) {
      parts.push(`<text x="${n(centres[i]!)}" y="${height - 6}" font-size="${FONT}" fill="${inks.muted}" text-anchor="middle">${escapeXml(labels[i]!)}</text>`);
    }
  } else {
    xScale.ticks.forEach((tick, i) => {
      const x = n(px(tick));
      if (i > 0) parts.push(`<line x1="${x}" x2="${x}" y1="${top}" y2="${n(bottom)}" stroke="${inks.grid}" stroke-width="1"/>`);
      const anchor = i === 0 ? "start" : i === xScale.ticks.length - 1 ? "end" : "middle";
      parts.push(`<text x="${x}" y="${height - 6}" font-size="${FONT}" fill="${inks.muted}" text-anchor="${anchor}">${escapeXml(formatNumber(tick))}</text>`);
    });
  }
  const points = scatterPoints(xValues, series.map((s) => s.values)).map((point) => ({
    ...point,
    sx: px(point.x),
    sy: py(point.y),
  }));
  for (const point of points) {
    // Slightly see-through, ringed in the surface colour, so overlapping dots stay countable.
    parts.push(`<circle cx="${n(point.sx)}" cy="${n(point.sy)}" r="4.5" fill="${series[point.series]!.color}" fill-opacity="0.9" stroke="${inks.surface}" stroke-width="1.5"/>`);
  }
  return {
    body: parts.join(""),
    hit(x, y) {
      const found = nearestPoint(points.map((p) => [p.sx, p.sy] as const), x, y, HIT_RADIUS);
      if (found === null) return null;
      const point = points[found]!;
      const s = series[point.series]!;
      return {
        title: categorical ? labels[point.index]! : `x = ${labels[point.index]}`,
        rows: [{ color: s.color, name: s.name, value: format(point.y) }],
        anchorX: point.sx,
        points: [{ x: point.sx, y: point.sy, color: s.color }],
      };
    },
  };
}

// ── Radar ────────────────────────────────────────────────────────────────────

/** Whether spoke `axis` of `count` points sideways (its name sits left or right of the rim, not above or below). */
function sideSpoke(axis: number, count: number): boolean {
  return Math.abs(Math.sin((axis / count) * Math.PI * 2)) >= 0.2;
}

/**
 * The radar's radius at a width: what's left after the side spokes' names (capped at 30% of the
 * width each side), at most 160px. The top and bottom names have the full width, so they don't
 * shrink it.
 */
function radarRadius(labels: readonly string[], width: number): number {
  const side = Math.max(0, ...labels.map((label, i) => (sideSpoke(i, labels.length) ? label.length * CHAR : 0)));
  return Math.max(40, Math.min(160, width / 2 - Math.min(side, width * 0.3) - 14));
}

/** A radar chart's height: the circle plus room for the names above and below it. */
export function radarChartHeight(labels: readonly string[], width: number): number {
  return Math.round(radarRadius(labels, width) * 2 + 56);
}

/**
 * A radar chart: a spoke per label (the first straight up, then clockwise), rings at readable
 * steps from zero, and each series a translucent polygon with a 2px edge. The read-out takes the
 * spoke nearest the pointer's angle.
 */
export function radarChart(input: LineChartInput & { readonly format?: Format }): ChartRender {
  const { labels, series, width, height, inks } = input;
  const format = input.format ?? defaultFormat;
  const count = labels.length;
  const values = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const scale = niceScale(0, Math.max(0, ...values), 4, true);
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(radarRadius(labels, width), height / 2 - 26);
  const ratio = (v: number) => Math.max(0, v) / (scale.max || 1);
  const at = (axis: number, r: number) => radarPoint(cx, cy, radius, axis, count, r);
  const polygon = (r: number) => labels.map((_, i) => at(i, r).map(n).join(",")).join(" ");
  const parts: string[] = [];

  scale.ticks.slice(1).forEach((tick) => {
    parts.push(`<polygon points="${polygon(ratio(tick))}" fill="none" stroke="${inks.grid}" stroke-width="1"/>`);
    const [, ty] = at(0, ratio(tick));
    parts.push(`<text x="${n(cx + 4)}" y="${n(ty + FONT * 0.9)}" font-size="${FONT - 1}" fill="${inks.muted}">${escapeXml(formatNumber(tick))}</text>`);
  });
  labels.forEach((label, i) => {
    const [x, y] = at(i, 1);
    parts.push(`<line x1="${n(cx)}" y1="${n(cy)}" x2="${n(x)}" y2="${n(y)}" stroke="${inks.grid}" stroke-width="1"/>`);
    // Names sit just past the rim, aligned away from the centre.
    const [lx, ly] = radarPoint(cx, cy, radius + 10, i, count, 1);
    const dx = lx - cx;
    const anchor = Math.abs(dx) < radius * 0.2 ? "middle" : dx > 0 ? "start" : "end";
    const dy = ly - cy;
    const baseline = ly + (Math.abs(dy) < radius * 0.2 ? FONT * 0.35 : dy > 0 ? FONT : 0);
    // Side names have the space beside the rim; names above and below have the width.
    const room = anchor === "middle" ? width - 16 : anchor === "start" ? width - lx - 6 : lx - 6;
    parts.push(`<text x="${n(lx)}" y="${n(baseline)}" font-size="${FONT}" fill="${inks.muted}" text-anchor="${anchor}">${escapeXml(fitLabel(label, room))}</text>`);
  });
  for (const s of series) {
    const vertices = labels.map((_, i) => at(i, ratio(s.values[i] ?? 0)));
    parts.push(
      `<polygon points="${vertices.map((v) => v.map(n).join(",")).join(" ")}" fill="${s.color}" fill-opacity="0.15" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"/>`,
    );
    vertices.forEach(([x, y], i) => {
      if (s.values[i] === null || s.values[i] === undefined) return;
      parts.push(`<circle cx="${n(x)}" cy="${n(y)}" r="3.5" fill="${s.color}" stroke="${inks.surface}" stroke-width="1.5"/>`);
    });
  }
  return {
    body: parts.join(""),
    hit(x, y) {
      if (count === 0) return null;
      // The pointer's angle from straight up, clockwise, to the nearest spoke.
      const angle = (Math.atan2(x - cx, cy - y) + Math.PI * 2) % (Math.PI * 2);
      const axis = Math.round(angle / ((Math.PI * 2) / count)) % count;
      return {
        title: labels[axis]!,
        rows: series.map((s) => {
          const v = s.values[axis];
          return { color: s.color, name: s.name, value: v === null || v === undefined ? "—" : format(v) };
        }),
        anchorX: at(axis, 1)[0],
        points: series.flatMap((s) => {
          const v = s.values[axis];
          if (v === null || v === undefined) return [];
          const [px, py] = at(axis, ratio(v));
          return [{ x: px, y: py, color: s.color }];
        }),
      };
    },
  };
}

// ── Small charts ─────────────────────────────────────────────────────────────

/** A sparkline: the values as a 1.5px line across the box, the last one dotted. */
export function sparklineBody(values: readonly number[], width: number, height: number, color: string, surface: string): string {
  if (values.length === 0) return "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  // Room for the end dot (2.5px and its 1px ring) inside the box.
  const pad = 4;
  const x = (i: number) => (values.length === 1 ? width / 2 : pad + ((width - pad * 2) * i) / (values.length - 1));
  const y = (v: number) => (max === min ? height / 2 : height - pad - ((v - min) / (max - min)) * (height - pad * 2));
  const d = values.map((v, i) => `${i === 0 ? "M" : "L"}${n(x(i))} ${n(y(v))}`).join("");
  const last = values.length - 1;
  return (
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>` +
    `<circle cx="${n(x(last))}" cy="${n(y(values[last]!))}" r="2.5" fill="${color}" stroke="${surface}" stroke-width="1"/>`
  );
}

/** A semicircle arc from ratio `from` to `to` (0 at the left end, 1 at the right, over the top). */
function arcPath(cx: number, cy: number, radius: number, from: number, to: number): string {
  const [x1, y1] = dialPoint(cx, cy, radius, from);
  const [x2, y2] = dialPoint(cx, cy, radius, to);
  return `M${n(x1)} ${n(y1)}A${n(radius)} ${n(radius)} 0 0 1 ${n(x2)} ${n(y2)}`;
}

/** A gauge's height at a width: the half circle and the line of min and max under it. */
export function gaugeHeight(width: number): number {
  return Math.round(width / 2 + 22);
}

/**
 * A dial: a half-circle track, the value's share of it in `color`, the value in the text ink at
 * the centre and the ends' numbers under them, all three through `format` (with any unit).
 */
export function gaugeBody(
  input: { value: number; min: number; max: number; width: number; color: string; inks: ChartInks; format?: Format },
): string {
  const { value, min, max, width, color, inks } = input;
  const format = input.format ?? defaultFormat;
  const stroke = Math.max(8, Math.round(width / 18));
  const radius = width / 2 - stroke / 2 - 2;
  const cx = width / 2;
  const cy = radius + stroke / 2 + 2;
  const ratio = Math.min(1, Math.max(0, (value - min) / (max - min || 1)));
  // The track in a faint muted ink: a theme's grid colour can sit almost on its card colour.
  const parts = [`<path d="${arcPath(cx, cy, radius, 0, 1)}" fill="none" stroke="${inks.muted}" stroke-opacity="0.22" stroke-width="${stroke}" stroke-linecap="round"/>`];
  if (ratio > 0) parts.push(`<path d="${arcPath(cx, cy, radius, 0, ratio)}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round"/>`);
  const valueText = format(value);
  // A longer value (a unit, a big number) gets a smaller size so it stays inside the arc.
  const big = Math.round(Math.min(30, width / 7, (radius * 1.5) / Math.max(1, valueText.length * 0.62)));
  parts.push(`<text x="${n(cx)}" y="${n(cy - 2)}" font-size="${big}" font-weight="700" fill="${inks.text}" text-anchor="middle">${escapeXml(valueText)}</text>`);
  const under = cy + stroke / 2 + FONT + 4;
  // The ends' numbers line up with the track's outer edges, so they stay inside the box.
  parts.push(`<text x="${n(cx - radius - stroke / 2)}" y="${n(under)}" font-size="${FONT}" fill="${inks.muted}" text-anchor="start">${escapeXml(format(min))}</text>`);
  parts.push(`<text x="${n(cx + radius + stroke / 2)}" y="${n(under)}" font-size="${FONT}" fill="${inks.muted}" text-anchor="end">${escapeXml(format(max))}</text>`);
  return parts.join("");
}

/** `#rrggbb` channels, or null. */
function rgb(color: string): [number, number, number] | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())?.[1];
  if (!hex) return null;
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

/**
 * One step of a sequential scale: `t` (0..1) of the way from the surface to the hue, never fully
 * the surface so a small value still reads as a cell. Falls back to the hue when either isn't hex.
 */
export function sequentialColor(surface: string, hue: string, t: number): string {
  const a = rgb(surface);
  const b = rgb(hue);
  if (!a || !b) return hue;
  const k = 0.12 + 0.88 * Math.min(1, Math.max(0, t));
  return `#${a.map((c, i) => Math.round(c + (b[i]! - c) * k).toString(16).padStart(2, "0")).join("")}`;
}

/** The ink that reads on a fill: the dark one on light fills, the light one on dark. */
export function inkOn(fill: string, dark: string, light: string): string {
  const l = luminance(fill);
  return l !== null && l > 0.3 ? dark : light;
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
