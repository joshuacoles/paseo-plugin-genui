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
/** Rough width of a character at FONT px, for room and collisions; no text metrics in a plugin. */
const CHAR = 6.2;

export function escapeXml(text: string): string {
  return text.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const n = (value: number) => Number(value.toFixed(2));

/** The x position of each label: spread across the plot, ends on its edges. */
function xPositions(count: number, left: number, right: number): number[] {
  if (count <= 1) return [(left + right) / 2];
  return Array.from({ length: count }, (_, i) => left + ((right - left) * i) / (count - 1));
}

/**
 * Which x labels to print so neighbours don't collide: every k-th from the
 * first, and always the last, dropping the one before it when they'd touch.
 */
export function shownLabels(labels: readonly string[], plotWidth: number): number[] {
  if (labels.length === 0) return [];
  const widest = Math.max(1, ...labels.map((label) => label.length)) * CHAR + 8;
  const spacing = labels.length > 1 ? plotWidth / (labels.length - 1) : plotWidth;
  const stride = Math.max(1, Math.ceil(widest / spacing));
  const shown: number[] = [];
  for (let i = 0; i < labels.length; i += stride) shown.push(i);
  const last = labels.length - 1;
  if (shown[shown.length - 1] !== last) {
    if ((last - shown[shown.length - 1]!) * spacing < widest) shown.pop();
    shown.push(last);
  }
  return shown;
}

/** The chart's elements, drawn in a `width × height` box. */
export function lineChartBody({ labels, series, width, height, inks }: LineChartInput): string {
  const values = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const scale = values.length > 0 ? niceScale(Math.min(...values), Math.max(...values), 4) : niceScale(0, 1, 4);
  const tickText = scale.ticks.map((tick) => formatNumber(tick));
  const left = Math.ceil(Math.max(...tickText.map((t) => t.length)) * CHAR) + 10;
  const right = width - 12;
  const top = 8;
  const bottom = height - 22;
  const y = (v: number) => bottom - ((v - scale.min) / (scale.max - scale.min || 1)) * (bottom - top);
  const xs = xPositions(labels.length, left, right);
  const parts: string[] = [];

  // Recessive grid and its labels.
  scale.ticks.forEach((tick, i) => {
    const ty = n(y(tick));
    const isZero = tick === 0 && scale.min < 0;
    parts.push(`<line x1="${left}" x2="${right}" y1="${ty}" y2="${ty}" stroke="${isZero ? inks.axis : inks.grid}" stroke-width="1"/>`);
    parts.push(`<text x="${left - 6}" y="${n(ty + FONT * 0.35)}" font-size="${FONT}" fill="${inks.muted}" text-anchor="end">${escapeXml(tickText[i]!)}</text>`);
  });
  parts.push(`<line x1="${left}" x2="${right}" y1="${n(bottom)}" y2="${n(bottom)}" stroke="${inks.axis}" stroke-width="1"/>`);

  // x labels that fit; the ends align to the plot's edges.
  for (const i of shownLabels(labels, right - left)) {
    const anchor = labels.length === 1 ? "middle" : i === 0 ? "start" : i === labels.length - 1 ? "end" : "middle";
    parts.push(`<text x="${n(xs[i]!)}" y="${height - 6}" font-size="${FONT}" fill="${inks.muted}" text-anchor="${anchor}">${escapeXml(labels[i]!)}</text>`);
  }

  // Lines: 2px, broken where a value is missing; markers when there are few points.
  const markers = labels.length <= 16;
  for (const s of series) {
    let d = "";
    let pen = false;
    s.values.forEach((v, i) => {
      if (v === null || i >= xs.length) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${n(xs[i]!)} ${n(y(v))}`;
      pen = true;
    });
    if (d) parts.push(`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
    if (markers) {
      s.values.forEach((v, i) => {
        if (v === null || i >= xs.length) return;
        // A ring in the surface colour keeps overlapping markers apart.
        parts.push(`<circle cx="${n(xs[i]!)}" cy="${n(y(v))}" r="4" fill="${s.color}" stroke="${inks.surface}" stroke-width="2"/>`);
      });
    }
  }
  return parts.join("");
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
