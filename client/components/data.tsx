import { Icon, ScrollView as PanelAwareScrollView, copyText, useToast } from "@getpaseo/plugin/client/react-native";
import { InlineMarkdown } from "../markdown";
import React, { useCallback, useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, type ScrollView as RNScrollView } from "react-native";
import { calendarLayout, calendarStats, dayLabel, readDays } from "../../shared/logic/calendarMath";
import { percentages, pieSlices } from "../../shared/logic/chartMath";
import { barChart, barChartHeight, lineChart, luminance, radarChart, radarChartHeight, scatterChart, rectSvg, SERIES_DARK, SERIES_LIGHT, squareSvg, type ChartRender, type Readout } from "../../shared/logic/svg-chart";
import { buildTree, defaultExpanded, timelineEntries, visibleRows } from "../../shared/logic/content-model";
import {
  addMonths,
  dayKey,
  initialMonth,
  localToday,
  monthKey,
  monthWeeks,
  parseEvents,
  parseMonth,
} from "../../shared/logic/explain-logic";
import {
  asRecord,
  finiteNumber,
  formatNumber,
  isNode,
  isObject,
  list,
  optionalText,
  text,
  tone,
  type Props,
  type Tone,
} from "../../shared/logic/values";
import { ErrorLine, RenderNode } from "../node-renderer";
import { InTableContext, propsKey, toneColor, usePersistedState, useUiRuntime } from "../runtime";
import { hasOwnNumber } from "../../shared/logic/reply";
import { useItemFeedback } from "./feedback";

export function Table({ props }: { props: Props }) {
  const { theme, compact } = useUiRuntime();
  const columns = list(props.columns).map((col) => {
    const rec = asRecord(col);
    return rec ? text(rec.label ?? rec.key) : text(col);
  });
  const rows = list(props.rows);
  const feedback = useItemFeedback(`table:${propsKey(props.rows)}`, { comments: props.comments === true, editable: false });
  // Native sizes flex cells from each row's content, so columns get an explicit width.
  const [viewport, setViewport] = useState<number | null>(null);
  const available = (viewport ?? 0) - StyleSheet.hairlineWidth * 2;
  const columnWidth = Math.max(110, available / Math.max(1, columns.length));

  return (
    <InTableContext.Provider value={true}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={!compact}
        onLayout={(event) => setViewport(event.nativeEvent.layout.width)}
      >
        <View
          style={{
            borderRadius: 8,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: theme.colors.border,
            overflow: "hidden",
          }}
        >
          <View
            style={{
              flexDirection: "row",
              backgroundColor: theme.colors.surface2,
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: theme.colors.border,
            }}
          >
            {columns.map((col, idx) => (
              <View
                key={`${col}:${idx}`}
                style={{ width: columnWidth, paddingHorizontal: 10, paddingVertical: 8 }}
              >
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontWeight: "600" }}>
                  {col}
                </Text>
              </View>
            ))}
          </View>
          {rows.map((row, rIdx) => {
            const rec = asRecord(row);
            const cells = Array.isArray(row)
              ? row
              : rec
                ? columns.map((c) => rec[c] ?? null)
                : [row];
            const first = isNode(cells[0]) ? "" : text(cells[0]);
            const controls = feedback.controls(rIdx, `row ${rIdx + 1}${first ? ` (${first})` : ""}`, {});
            return (
              <View
                key={rIdx}
                style={{
                  borderTopWidth: rIdx === 0 ? 0 : StyleSheet.hairlineWidth,
                  borderTopColor: theme.colors.border,
                }}
              >
              <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
                {columns.map((_, cIdx) => {
                  const cell = cells[cIdx];
                  return (
                    <View
                      key={cIdx}
                      style={{ width: columnWidth, paddingHorizontal: 10, paddingVertical: 8 }}
                    >
                      {isNode(cell) ? (
                        <RenderNode node={cell} />
                      ) : (
                        <Text selectable style={{ color: theme.colors.foreground, fontSize: 12.5 }}>
                          {text(cell)}
                        </Text>
                      )}
                    </View>
                  );
                })}
              </View>
              {controls ? <View style={{ paddingHorizontal: 10, paddingBottom: 8 }}>{controls}</View> : null}
              </View>
            );
          })}
        </View>
      </ScrollView>
    </InTableContext.Provider>
  );
}

interface ParsedSeries {
  name: string;
  values: (number | null)[];
  tone: Tone;
}

function parseChartSeries(raw: unknown): ParsedSeries[] {
  if (Array.isArray(raw)) {
    return [
      {
        name: "Value",
        values: raw.map((v) => finiteNumber(v)),
        tone: "info",
      },
    ];
  }
  if (isObject(raw)) {
    const tones: Tone[] = ["info", "good", "warn", "bad", "neutral"];
    return Object.entries(raw).map(([name, entry], idx) => {
      if (Array.isArray(entry)) {
        return {
          name,
          values: entry.map((v) => finiteNumber(v)),
          tone: tones[idx % tones.length]!,
        };
      }
      if (isObject(entry) && Array.isArray(entry.values)) {
        return {
          name,
          values: entry.values.map((v) => finiteNumber(v)),
          tone: tone(entry.tone as never),
        };
      }
      return { name, values: [], tone: tones[idx % tones.length]! };
    });
  }
  return [];
}

export function Chart({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const chartType = text(props.type) || "bar";
  const labels = list(props.labels).map((l) => text(l));
  const series = useMemo(() => parseChartSeries(props.series), [props.series]);
  const unit = optionalText(props.unit) ?? "";
  const fmtVal = (v: number) => (unit ? `${formatNumber(v)} ${unit}`.trim() : formatNumber(v));

  if (series.length === 0) return <ErrorLine message="Chart series is empty" />;

  const stacked = props.stacked === true;
  if (chartType === "line") return <SvgLineChart labels={labels} series={series} unit={unit} stacked={stacked} area={stacked} />;
  if (chartType === "area") return <SvgLineChart labels={labels} series={series} unit={unit} area stacked={stacked} />;
  if (chartType === "bar") return <SvgBarChart labels={labels} series={series} unit={unit} stacked={stacked} />;
  if (chartType === "scatter" || chartType === "radar") {
    return <SvgPointChart kind={chartType} labels={labels} series={series} unit={unit} />;
  }

  if (chartType === "pie" || chartType === "funnel") {
    const first = series[0]!;
    const slices = pieSlices(labels, first.values, 8);
    const shares = percentages(slices.map((s) => s.value));
    const maxVal = Math.max(1, ...slices.map((s) => s.value));
    return (
      <View style={{ gap: 8 }}>
        {slices.map((slice, idx) => {
          const pct = chartType === "funnel" ? Math.round((slice.value / maxVal) * 100) : shares[idx] ?? 0;
          return (
            <View key={`${slice.label}:${idx}`} style={{ gap: 4 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ color: theme.colors.foreground, fontSize: 12.5 }}>{slice.label}</Text>
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                  {fmtVal(slice.value)} ({pct}%)
                </Text>
              </View>
              <View
                style={{
                  height: 10,
                  borderRadius: 5,
                  backgroundColor: theme.colors.surface2,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    width: `${Math.max(2, Math.min(100, pct))}%`,
                    height: "100%",
                    backgroundColor: toneColor(theme, first.tone),
                    borderRadius: 5,
                  }}
                />
              </View>
            </View>
          );
        })}
      </View>
    );
  }

  if (chartType === "heatmap") {
    const allNums = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
    const maxVal = Math.max(1, ...allNums);
    return (
      <ScrollView horizontal>
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: "row", gap: 4, paddingLeft: 80 }}>
            {labels.map((l, idx) => (
              <View key={idx} style={{ width: 54, alignItems: "center" }}>
                <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
                  {l}
                </Text>
              </View>
            ))}
          </View>
          {series.map((row, rIdx) => (
            <View key={rIdx} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Text
                numberOfLines={1}
                style={{ width: 76, color: theme.colors.foregroundMuted, fontSize: 11.5 }}
              >
                {row.name}
              </Text>
              {labels.map((_, cIdx) => {
                const v = row.values[cIdx] ?? 0;
                const intensity = Math.max(0.12, Math.min(1, v / maxVal));
                return (
                  <View
                    key={cIdx}
                    style={{
                      width: 54,
                      height: 28,
                      borderRadius: 4,
                      backgroundColor: theme.colors.surface2,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: theme.colors.border,
                      alignItems: "center",
                      justifyContent: "center",
                      opacity: v > 0 ? intensity : 0.4,
                    }}
                  >
                    <Text style={{ color: theme.colors.foreground, fontSize: 11 }}>{formatNumber(v)}</Text>
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
    );
  }

  const allValues = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const maxAbs = Math.max(1, ...allValues.map((v) => Math.abs(v)));

  return (
    <View style={{ gap: 10 }}>
      {series.length > 1 ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {series.map((s, idx) => (
            <View key={idx} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: toneColor(theme, s.tone),
                }}
              />
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{s.name}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <View style={{ gap: 8 }}>
        {labels.map((label, lIdx) => (
          <View key={`${label}:${lIdx}`} style={{ gap: 4 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
              <Text style={{ color: theme.colors.foreground, fontSize: 12.5 }}>{label}</Text>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                {series
                  .map((s) => {
                    const v = s.values[lIdx];
                    return v === null || v === undefined ? "—" : fmtVal(v);
                  })
                  .join(" / ")}
              </Text>
            </View>
            <View style={{ gap: 3 }}>
              {series.map((s, sIdx) => {
                const v = s.values[lIdx] ?? 0;
                const pct = Math.min(100, Math.max(2, Math.round((Math.abs(v) / maxAbs) * 100)));
                return (
                  <View
                    key={sIdx}
                    style={{
                      height: series.length > 1 ? 7 : 9,
                      borderRadius: 4,
                      backgroundColor: theme.colors.surface2,
                      overflow: "hidden",
                    }}
                  >
                    <View
                      style={{
                        width: `${pct}%`,
                        height: "100%",
                        backgroundColor: toneColor(theme, s.tone),
                        borderRadius: 4,
                      }}
                    />
                  </View>
                );
              })}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Chart height: 40% of the width, so wide screens don't flatten the lines, kept between 200 and 320 px. */
function lineChartHeight(width: number): number {
  return Math.round(Math.min(320, Math.max(200, width * 0.4)));
}

/** React's own createElement, for DOM elements react-native-web passes through (the web's SVG). */
const domElement = React.createElement as unknown as (type: string, props: Record<string, unknown>) => React.ReactElement;

/** The theme's chart colours: series in fixed order, light or dark steps by the surface, and the inks. */
function useChartTheme() {
  const { theme } = useUiRuntime();
  // Dark by the surface; by the ink when the surface isn't a hex colour.
  const surfaceLight = luminance(theme.colors.surface1);
  const dark = surfaceLight !== null ? surfaceLight < 0.4 : (luminance(theme.colors.foreground) ?? 0) > 0.5;
  return useMemo(
    () => ({
      theme,
      palette: dark ? SERIES_DARK : SERIES_LIGHT,
      inks: {
        text: theme.colors.foreground,
        muted: theme.colors.foregroundMuted,
        grid: theme.colors.border,
        axis: theme.colors.foregroundMuted,
        surface: theme.colors.surface1,
      },
    }),
    [theme, dark],
  );
}

/** The series a chart draws, coloured in fixed order; past the palette, series aren't drawn rather than repainted. */
function colouredSeries(series: readonly ParsedSeries[], palette: readonly string[]) {
  return series.slice(0, palette.length).map((s, idx) => ({ name: s.name, values: s.values, color: palette[idx]! }));
}

/** A legend for two or more series (a single series is named by its card), and the unit. */
function ChartLegend({ series, unit, swatch = "line" }: { series: readonly { name: string; color: string }[]; unit: string; swatch?: "line" | "box" | "dot" }) {
  const { theme } = useUiRuntime();
  if (series.length < 2 && !unit) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
      {series.length > 1
        ? series.map((s) => (
            <View key={s.name} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View
                style={
                  swatch === "line"
                    ? { width: 12, height: 2, borderRadius: 1, backgroundColor: s.color }
                    : { width: 9, height: 9, borderRadius: swatch === "dot" ? 4.5 : 2, backgroundColor: s.color }
                }
              />
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{s.name}</Text>
            </View>
          ))
        : null}
      {unit ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>({unit})</Text> : null}
    </View>
  );
}

/**
 * Any chart drawn as SVG: real DOM SVG on the web and desktop, and on iOS and Android through the
 * plugin Icon, the one SVG renderer a plugin can reach there. Icon draws at a square size, so
 * native gets a width × width SVG with the chart at its top, clipped below. A layer of Views over
 * either reads values out with what the chart's `hit` returns: hover on the web, tap and drag on
 * a phone.
 */
function ChartFrame({
  build,
  heightFor = lineChartHeight,
  legend,
  accessibilityLabel,
}: {
  build(width: number, height: number): ChartRender | null;
  heightFor?(width: number): number;
  legend?: React.ReactNode;
  accessibilityLabel: string;
}) {
  const [width, setWidth] = useState(0);
  const [readout, setReadout] = useState<Readout | null>(null);
  const height = heightFor(width);
  const web = Platform.OS === "web";
  const render = useMemo(() => (width > 0 ? build(width, height) : null), [build, width, height]);
  const pick = (x: number | undefined, y: number | undefined) => {
    if (render === null || x === undefined || !Number.isFinite(x)) return;
    setReadout(render.hit(x, y !== undefined && Number.isFinite(y) ? y : height / 2));
  };
  const layer = readout !== null ? <ReadoutLayer readout={readout} width={width} height={height} /> : null;

  return (
    <View style={{ gap: 6 }}>
      {legend}
      <TouchOwner onWidth={setWidth} width={width} height={height} accessibilityLabel={accessibilityLabel}>
        {render === null
          ? null
          : web
            ? domElement("div", { style: { width, height }, dangerouslySetInnerHTML: { __html: rectSvg(render.body, width, height) } })
            : <Icon icon={{ svg: squareSvg(render.body, width) }} size={width} />}
        {web ? (
          // The web: hover, and press for touch screens running the web app.
          <View
            style={StyleSheet.absoluteFill}
            onStartShouldSetResponder={() => true}
            onResponderTerminationRequest={() => true}
            onResponderGrant={(event) => pick(event.nativeEvent.locationX, event.nativeEvent.locationY)}
            onResponderMove={(event) => pick(event.nativeEvent.locationX, event.nativeEvent.locationY)}
            {...{
              onPointerMove: (event: { nativeEvent: { offsetX?: number; offsetY?: number; locationX?: number; locationY?: number } }) =>
                pick(event.nativeEvent.offsetX ?? event.nativeEvent.locationX, event.nativeEvent.offsetY ?? event.nativeEvent.locationY),
              onPointerLeave: () => setReadout(null),
            }}
          >
            {layer}
          </View>
        ) : (
          <>
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              {layer}
            </View>
            <TouchScrubber width={width} onPick={pick} />
          </>
        )}
      </TouchOwner>
    </View>
  );
}

/** The read-out: a crosshair or a band, the marks under the pointer ringed, and a tooltip beside them. */
function ReadoutLayer({ readout, width, height }: { readout: Readout; width: number; height: number }) {
  const { theme } = useUiRuntime();
  const right = readout.anchorX > width / 2;
  return (
    <>
      {readout.band ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: readout.band.x,
            top: readout.band.y,
            width: readout.band.width,
            height: readout.band.height,
            backgroundColor: theme.colors.foregroundMuted,
            opacity: 0.12,
            borderRadius: 4,
          }}
        />
      ) : null}
      {readout.crosshair ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: readout.crosshair.x - 0.5,
            top: readout.crosshair.top,
            width: 1,
            height: readout.crosshair.bottom - readout.crosshair.top,
            backgroundColor: theme.colors.foregroundMuted,
            opacity: 0.6,
          }}
        />
      ) : null}
      {readout.points.map((point, idx) => (
        <View
          key={idx}
          pointerEvents="none"
          style={{
            position: "absolute",
            left: point.x - 6,
            top: point.y - 6,
            width: 12,
            height: 12,
            borderRadius: 6,
            backgroundColor: point.color,
            borderWidth: 2,
            borderColor: theme.colors.surface1,
          }}
        />
      ))}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: Math.min(8, height / 4),
          // Beside the anchor, on whichever side has room.
          ...(right ? { right: width - readout.anchorX + 10 } : { left: readout.anchorX + 10 }),
          maxWidth: Math.max(140, width / 2 - 20),
          paddingHorizontal: 8,
          paddingVertical: 6,
          gap: 3,
          borderRadius: 6,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface2,
        }}
      >
        {readout.title ? (
          <Text style={{ color: theme.colors.foreground, fontSize: 12, fontWeight: "600" }}>{readout.title}</Text>
        ) : null}
        {readout.rows.map((row, idx) => (
          <View key={`${row.name}:${idx}`} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {row.color ? (
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: row.color }} />
            ) : (
              <View style={{ width: 8 }} />
            )}
            {row.name && (readout.rows.length > 1 || !row.color) ? (
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{row.name}</Text>
            ) : null}
            <Text style={{ color: theme.colors.foreground, fontSize: 12, fontVariant: ["tabular-nums"] }}>{row.value}</Text>
          </View>
        ))}
      </View>
    </>
  );
}

/** Bar charts: columns, or horizontal bars when the category names don't fit; side by side or `stacked`. */
function SvgBarChart({ labels, series, unit, stacked }: { labels: string[]; series: ParsedSeries[]; unit: string; stacked: boolean }) {
  const { palette, inks } = useChartTheme();
  const drawn = useMemo(() => colouredSeries(series, palette), [series, palette]);
  const format = useCallback((v: number) => (unit ? `${formatNumber(v)} ${unit}` : formatNumber(v)), [unit]);
  const build = useCallback(
    (width: number, height: number) => barChart({ labels, series: drawn, width, height, inks, stacked, format }),
    [labels, drawn, inks, stacked, format],
  );
  const heightFor = useCallback(
    (width: number) => barChartHeight(labels, drawn.length, stacked, width),
    [labels, drawn.length, stacked],
  );
  return (
    <ChartFrame
      build={build}
      heightFor={heightFor}
      legend={<ChartLegend series={drawn} unit={unit} swatch="box" />}
      accessibilityLabel={`${stacked ? "Stacked bar" : "Bar"} chart of ${drawn.map((s) => s.name).join(", ")} across ${labels.length} categories`}
    />
  );
}

/** Scatter (the labels are the x values) and radar charts: one frame each, read out by nearest dot or spoke. */
function SvgPointChart({ kind, labels, series, unit }: { kind: "scatter" | "radar"; labels: string[]; series: ParsedSeries[]; unit: string }) {
  const { palette, inks } = useChartTheme();
  const drawn = useMemo(() => colouredSeries(series, palette), [series, palette]);
  const format = useCallback((v: number) => (unit ? `${formatNumber(v)} ${unit}` : formatNumber(v)), [unit]);
  const build = useCallback(
    (width: number, height: number) =>
      (kind === "scatter" ? scatterChart : radarChart)({ labels, series: drawn, width, height, inks, format }),
    [kind, labels, drawn, inks, format],
  );
  const heightFor = useCallback(
    (width: number) => (kind === "radar" ? radarChartHeight(labels, width) : lineChartHeight(width)),
    [kind, labels],
  );
  return (
    <ChartFrame
      build={build}
      heightFor={heightFor}
      legend={<ChartLegend series={drawn} unit={unit} swatch={kind === "scatter" ? "dot" : "box"} />}
      accessibilityLabel={`${kind === "scatter" ? "Scatter" : "Radar"} chart of ${drawn.map((s) => s.name).join(", ")}`}
    />
  );
}

/** Line and area charts (`area`; stacked with `stacked`). */
function SvgLineChart({
  labels,
  series,
  unit,
  area = false,
  stacked = false,
}: {
  labels: string[];
  series: ParsedSeries[];
  unit: string;
  area?: boolean;
  stacked?: boolean;
}) {
  const { palette, inks } = useChartTheme();
  const drawn = useMemo(() => colouredSeries(series, palette), [series, palette]);
  const format = useCallback((v: number) => (unit ? `${formatNumber(v)} ${unit}` : formatNumber(v)), [unit]);
  const build = useCallback(
    (width: number, height: number) => lineChart({ labels, series: drawn, width, height, inks, area, stacked, format }),
    [labels, drawn, inks, area, stacked, format],
  );
  const kind = stacked ? "Stacked area chart" : area ? "Area chart" : "Line chart";
  return (
    <ChartFrame
      build={build}
      legend={<ChartLegend series={drawn} unit={unit} swatch={area || stacked ? "box" : "line"} />}
      accessibilityLabel={`${kind} of ${drawn.map((s) => s.name).join(", ")} over ${labels.length} points`}
    />
  );
}

/** The chart's box: its width is measured, its height fixed, anything past it clipped. */
function TouchOwner({
  onWidth,
  height,
  accessibilityLabel,
  children,
}: {
  onWidth(width: number): void;
  width: number;
  height: number;
  accessibilityLabel: string;
  children: React.ReactNode;
}) {
  return (
    <View
      onLayout={(event) => onWidth(Math.floor(event.nativeEvent.layout.width))}
      style={{ height, overflow: "hidden" }}
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
    >
      {children}
    </View>
  );
}

/** How many chart widths the scrubber can travel either way from its rest in the middle. */
const SCRUB_REACH = 1;

/**
 * Tap and drag on a phone without the drag also opening Paseo's sidebar or a panel. Those swipes
 * are native gestures a plain view can't hold off, but Paseo's own horizontal ScrollView (the
 * plugin SDK's) keeps every touch it scrolls with. So the input is a transparent horizontal
 * scroller over the chart, three widths wide and resting in the middle: a tap reads where the
 * finger landed, a drag turns how far it has scrolled into how far the finger moved, and on
 * release it returns to the middle unseen. A vertical swipe still scrolls the chat.
 */
function TouchScrubber({ width, onPick }: { width: number; onPick(x: number, y: number): void }) {
  const scroller = React.useRef<RNScrollView | null>(null);
  const rest = width * SCRUB_REACH;
  const offset = React.useRef(rest);
  const start = React.useRef<{ x: number; y: number; offset: number } | null>(null);
  const dragging = React.useRef(false);

  const recenter = () => {
    offset.current = rest;
    scroller.current?.scrollTo({ x: rest, animated: false });
  };
  // Back to the middle whenever the width changes (and on first layout, for Android).
  React.useEffect(() => {
    if (width > 0) recenter();
  }, [width]);

  if (width <= 0) return null;
  return (
    <PanelAwareScrollView
      ref={scroller}
      horizontal
      style={StyleSheet.absoluteFill}
      contentContainerStyle={{ width: width * (1 + 2 * SCRUB_REACH) }}
      contentOffset={{ x: rest, y: 0 }}
      showsHorizontalScrollIndicator={false}
      bounces={false}
      overScrollMode="never"
      decelerationRate={0}
      scrollEventThrottle={16}
      onTouchStart={(event) => {
        // Inside the content, so the finger's x on the chart is its x less how far it's scrolled.
        const x = event.nativeEvent.locationX - offset.current;
        // A drag only moves along x (a vertical one scrolls the chat), so y stays where it landed.
        const y = event.nativeEvent.locationY;
        start.current = { x, y, offset: offset.current };
        onPick(x, y);
      }}
      onScrollBeginDrag={() => {
        dragging.current = true;
      }}
      onScroll={(event) => {
        offset.current = event.nativeEvent.contentOffset.x;
        // A finger moving right scrolls the content back: the chart x moves the other way.
        if (dragging.current && start.current) {
          onPick(start.current.x + (start.current.offset - offset.current), start.current.y);
        }
      }}
      onScrollEndDrag={() => {
        dragging.current = false;
        recenter();
      }}
      onMomentumScrollEnd={recenter}
    >
      <View style={{ width: width * (1 + 2 * SCRUB_REACH), height: "100%" }} />
    </PanelAwareScrollView>
  );
}

export function Sparkline({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const values = list(props.values)
    .map((v) => finiteNumber(v))
    .filter((v): v is number => v !== null);
  const t = tone(props.tone);
  const color = toneColor(theme, t === "neutral" ? "info" : t);
  if (values.length === 0) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 2, height: 24 }}>
        {values.map((v, idx) => {
          const h = Math.max(3, Math.round(((v - min) / span) * 22));
          return (
            <View
              key={idx}
              style={{
                width: 4,
                height: h,
                borderRadius: 2,
                backgroundColor: color,
              }}
            />
          );
        })}
      </View>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>
        {formatNumber(values[values.length - 1]!)}
      </Text>
    </View>
  );
}

export function Progress({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const value = finiteNumber(props.value) ?? 0;
  const max = finiteNumber(props.max) ?? 100;
  const label = optionalText(props.label);
  const t = tone(props.tone);
  const pct = max > 0 ? Math.min(100, Math.max(0, Math.round((value / max) * 100))) : 0;
  const color = toneColor(theme, t === "neutral" ? "info" : t);

  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        {label ? <Text style={{ color: theme.colors.foreground, fontSize: 12.5 }}>{label}</Text> : <View />}
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{pct}%</Text>
      </View>
      <View
        style={{
          height: 8,
          borderRadius: 4,
          backgroundColor: theme.colors.surface2,
          overflow: "hidden",
        }}
      >
        <View style={{ width: `${pct}%`, height: "100%", backgroundColor: color, borderRadius: 4 }} />
      </View>
    </View>
  );
}

export function Gauge({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const value = finiteNumber(props.value) ?? 0;
  const min = finiteNumber(props.min) ?? 0;
  const max = finiteNumber(props.max) ?? 100;
  const label = optionalText(props.label);
  const t = tone(props.tone);
  const span = Math.max(1, max - min);
  const pct = Math.min(100, Math.max(0, Math.round(((value - min) / span) * 100)));
  const color = toneColor(theme, t === "neutral" ? "info" : t);

  return (
    <View
      style={{
        borderRadius: 10,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        padding: 12,
        gap: 6,
      }}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{label ?? "Gauge"}</Text>
        <Text style={{ color, fontSize: 18, fontWeight: "700" }}>
          {formatNumber(value)} <Text style={{ fontSize: 11, fontWeight: "400" }}>/ {formatNumber(max)}</Text>
        </Text>
      </View>
      <View style={{ height: 10, borderRadius: 5, backgroundColor: theme.colors.surface1, overflow: "hidden" }}>
        <View style={{ width: `${pct}%`, height: "100%", backgroundColor: color, borderRadius: 5 }} />
      </View>
    </View>
  );
}

export function SegmentedBar({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const unit = optionalText(props.unit) ?? "";
  const parts = list(props.parts).flatMap((p) => {
    const rec = asRecord(p);
    if (!rec) return [];
    const val = finiteNumber(rec.value);
    if (val === null || val <= 0) return [];
    return [{ label: text(rec.label), value: val, tone: tone(rec.tone) }];
  });
  const shares = percentages(parts.map((p) => p.value));
  const tones: Tone[] = ["info", "good", "warn", "bad", "neutral"];

  return (
    <View style={{ gap: 8 }}>
      <View
        style={{
          flexDirection: "row",
          height: 12,
          borderRadius: 6,
          overflow: "hidden",
          backgroundColor: theme.colors.surface2,
          gap: 2,
        }}
      >
        {parts.map((part, idx) => {
          const t = part.tone === "neutral" ? tones[idx % tones.length]! : part.tone;
          return (
            <View
              key={idx}
              style={{
                flex: Math.max(1, shares[idx] ?? 1),
                backgroundColor: toneColor(theme, t),
              }}
            />
          );
        })}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        {parts.map((part, idx) => {
          const t = part.tone === "neutral" ? tones[idx % tones.length]! : part.tone;
          return (
            <View key={idx} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: toneColor(theme, t) }} />
              <Text style={{ color: theme.colors.foreground, fontSize: 12 }}>
                {part.label}:{" "}
                <Text style={{ color: theme.colors.foregroundMuted }}>
                  {formatNumber(part.value)}
                  {unit ? ` ${unit}` : ""} ({shares[idx] ?? 0}%)
                </Text>
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export function Steps({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const items = list(props.items);
  const feedback = useItemFeedback(`steps:${propsKey(props.items)}`, {
    comments: props.comments === true,
    editable: props.editable === true,
  });

  return (
    <View style={{ gap: 8 }}>
      {items.map((item, idx) => {
        const obj = asRecord(item) ?? { title: text(item) };
        const original = { title: text(obj.title ?? obj.label), detail: optionalText(obj.detail) ?? "" };
        const { title, detail } = feedback.fields(idx, original);
        const status = text(obj.status);
        const color =
          status === "done"
            ? theme.colors.statusSuccess
            : status === "blocked"
              ? theme.colors.statusDanger
              : status === "current"
                ? theme.colors.accent
                : theme.colors.foregroundMuted;
        return (
          <View key={idx} style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
            <View
              style={{
                width: 22,
                height: 22,
                borderRadius: 11,
                borderWidth: 1.5,
                borderColor: color,
                backgroundColor: theme.colors.surface2,
                alignItems: "center",
                justifyContent: "center",
                marginTop: 1,
              }}
            >
              <Text style={{ color, fontSize: 11, fontWeight: "700" }}>{idx + 1}</Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text selectable style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>
                {title}
              </Text>
              {detail ? (
                <Text selectable style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                  <InlineMarkdown text={detail} theme={theme} />
                </Text>
              ) : null}
              {feedback.controls(idx, hasOwnNumber(original.title) ? `step "${original.title}"` : `step ${idx + 1} (${original.title})`, original)}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function Timeline({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const entries = timelineEntries(list(props.items));

  return (
    <View style={{ gap: 10 }}>
      {entries.map((entry, idx) => (
        <View key={idx} style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: toneColor(theme, entry.tone),
              marginTop: 6,
            }}
          />
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
              <Text selectable style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600", flex: 1 }}>
                {entry.title}
              </Text>
              {entry.time ? (
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>{entry.time}</Text>
              ) : null}
            </View>
            {entry.detail ? (
              <Text selectable style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                <InlineMarkdown text={entry.detail} theme={theme} />
              </Text>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

export function Calendar({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const { events } = parseEvents(props.events);
  const requested = parseMonth(props.month);
  const today = useMemo(() => localToday(new Date()), []);
  const startMonth = useMemo(() => initialMonth(events, requested, today), [events, requested, today]);
  const [month, setMonth] = useState(startMonth);

  const weeks = useMemo(() => monthWeeks(month, 1), [month]);
  const byDay = useMemo(() => {
    const map = new Map<string, typeof events>();
    for (const ev of events) {
      map.set(ev.key, [...(map.get(ev.key) ?? []), ev]);
    }
    return map;
  }, [events]);

  return (
    <View
      style={{
        borderRadius: 10,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        padding: 12,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={{ color: theme.colors.foreground, fontSize: 13.5, fontWeight: "600" }}>
          {monthKey(month)}
        </Text>
        <View style={{ flexDirection: "row", gap: 6 }}>
          <Pressable
            onPress={() => setMonth((m) => addMonths(m, -1))}
            style={{ padding: 4, borderRadius: 4, backgroundColor: theme.colors.surface1 }}
          >
            <Icon name="ChevronLeft" size={14} color={theme.colors.foreground} />
          </Pressable>
          <Pressable
            onPress={() => setMonth((m) => addMonths(m, 1))}
            style={{ padding: 4, borderRadius: 4, backgroundColor: theme.colors.surface1 }}
          >
            <Icon name="ChevronRight" size={14} color={theme.colors.foreground} />
          </Pressable>
        </View>
      </View>
      {weeks.map((week, wIdx) => (
        <View key={wIdx} style={{ flexDirection: "row", gap: 4 }}>
          {week.map((day, dIdx) => {
            const key = day === null ? "" : dayKey({ ...month, day });
            const dayEvents = key ? byDay.get(key) ?? [] : [];
            return (
              <View
                key={dIdx}
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: 6,
                  padding: 4,
                  backgroundColor: day === null ? "transparent" : theme.colors.surface1,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: theme.colors.border,
                  gap: 2,
                }}
              >
                {day !== null ? (
                  <Text style={{ color: theme.colors.foregroundMuted, fontSize: 10.5 }}>{day}</Text>
                ) : null}
                {dayEvents.slice(0, 2).map((ev, eIdx) => (
                  <Text
                    key={eIdx}
                    numberOfLines={1}
                    style={{ color: toneColor(theme, ev.tone), fontSize: 10, fontWeight: "500" }}
                  >
                    {ev.title}
                  </Text>
                ))}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

export function CalendarHeatmap({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const { values } = useMemo(() => readDays(props.days), [props.days]);
  const label = optionalText(props.label);
  const stats = useMemo(() => calendarStats(values), [values]);
  const days = [...values.keys()].sort((a, b) => a - b);
  if (days.length === 0) return <ErrorLine message="CalendarHeatmap has no valid dates" />;
  const first = days[0]!;
  const last = Math.max(first + 28, days[days.length - 1]!);
  const layout = calendarLayout(first, last);
  const peakVal = stats.peak?.value ?? 1;

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ color: theme.colors.foreground, fontSize: 12.5, fontWeight: "500" }}>
          {label ?? "Activity"}
        </Text>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>
          {formatNumber(stats.total)} total · {stats.active} active days
          {stats.peak ? ` · peak ${formatNumber(stats.peak.value)} (${dayLabel(stats.peak.day)})` : ""}
        </Text>
      </View>
      <ScrollView horizontal>
        <View style={{ flexDirection: "row", gap: 3 }}>
          {Array.from({ length: Math.min(53, layout.weeks) }, (_, w) => (
            <View key={w} style={{ gap: 3 }}>
              {Array.from({ length: 7 }, (__, d) => {
                const day = layout.start + w * 7 + d;
                const val = values.get(day) ?? 0;
                const active = val > 0;
                return (
                  <View
                    key={d}
                    style={{
                      width: 11,
                      height: 11,
                      borderRadius: 2,
                      backgroundColor: active ? theme.colors.accent : theme.colors.surface2,
                      opacity: active ? Math.max(0.25, Math.min(1, val / peakVal)) : 0.4,
                    }}
                  />
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

export function Tree({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const roots = useMemo(() => buildTree(list(props.items)), [props.items]);
  const initialOpen = useMemo(() => [...defaultExpanded(roots)], [roots]);
  const [openIds, setOpenIds] = usePersistedState<string[]>(
    `tree:${propsKey(props.items)}`,
    initialOpen,
    (v) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : null),
  );
  const openSet = useMemo(() => new Set(openIds), [openIds]);
  const rows = useMemo(() => visibleRows(roots, (id) => openSet.has(id)), [roots, openSet]);

  return (
    <View
      style={{
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        paddingVertical: 6,
      }}
    >
      {rows.map(({ item, depth }) => {
        const isOpen = openSet.has(item.id);
        return (
          <Pressable
            key={item.id}
            onPress={() => {
              if (!item.folder) return;
              setOpenIds((prev) =>
                prev.includes(item.id) ? prev.filter((x) => x !== item.id) : [...prev, item.id],
              );
            }}
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingLeft: 10 + depth * 16,
              paddingRight: 10,
              paddingVertical: 5,
              gap: 8,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
              <Icon
                name={item.folder ? (isOpen ? "FolderOpen" : "Folder") : "FileText"}
                size={13}
                color={item.folder ? theme.colors.accent : theme.colors.foregroundMuted}
              />
              <Text selectable style={{ color: theme.colors.foreground, fontFamily: "monospace", fontSize: 12 }}>
                {item.label}
              </Text>
            </View>
            {item.note !== null ? (
              isNode(item.note) ? (
                <RenderNode node={item.note} />
              ) : (
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>
                  {text(item.note)}
                </Text>
              )
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const PROSE_LANGUAGES = new Set(["markdown", "md", "text", "txt"]);

export function Code({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const toast = useToast();
  const code = text(props.code);
  const language = optionalText(props.language);
  const wrap = language !== null && PROSE_LANGUAGES.has(language.toLowerCase());
  const codeText = (
    <Text
      selectable
      style={{
        color: theme.colors.foreground,
        fontFamily: "monospace",
        fontSize: 12,
        lineHeight: 18,
      }}
    >
      {code}
    </Text>
  );

  return (
    <View
      style={{
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        overflow: "hidden",
      }}
    >
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
          paddingHorizontal: 10,
          paddingVertical: 6,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.colors.border,
        }}
      >
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11, fontFamily: "monospace" }}>
          {language ?? "code"}
        </Text>
        <Pressable
          onPress={() => {
            void copyText(code).then(
              () => toast.show("Copied", { variant: "success" }),
              () => toast.error("Could not copy"),
            );
          }}
        >
          <Icon name="Copy" size={13} color={theme.colors.foregroundMuted} />
        </Pressable>
      </View>
      {wrap ? (
        <View style={{ padding: 10 }}>{codeText}</View>
      ) : (
        <ScrollView horizontal>
          <View style={{ padding: 10 }}>{codeText}</View>
        </ScrollView>
      )}
    </View>
  );
}

export function Snippet({ props }: { props: Props }) {
  const { theme, openFile } = useUiRuntime();
  const filePath = text(props.path);
  const from = finiteNumber(props.from) ?? 1;
  const code = text(props.code);
  const lines = code.split("\n");

  return (
    <View
      style={{
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        overflow: "hidden",
      }}
    >
      <Pressable
        onPress={() => {
          if (openFile) void openFile(filePath, Math.round(from));
        }}
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
          paddingHorizontal: 10,
          paddingVertical: 6,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.colors.border,
        }}
      >
        <Text style={{ color: theme.colors.accent, fontSize: 11.5, fontFamily: "monospace" }}>
          {filePath}:{Math.round(from)}
        </Text>
      </Pressable>
      <ScrollView horizontal>
        <View style={{ padding: 10, gap: 1 }}>
          {lines.map((line, idx) => (
            <View key={idx} style={{ flexDirection: "row", gap: 10 }}>
              <Text
                style={{
                  width: 34,
                  textAlign: "right",
                  color: theme.colors.foregroundMuted,
                  fontFamily: "monospace",
                  fontSize: 11.5,
                }}
              >
                {Math.round(from) + idx}
              </Text>
              <Text
                selectable
                style={{
                  color: theme.colors.foreground,
                  fontFamily: "monospace",
                  fontSize: 12,
                }}
              >
                {line}
              </Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

export function Diff({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const patch = text(props.patch);
  const lines = patch.split("\n");

  return (
    <View
      style={{
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        overflow: "hidden",
      }}
    >
      <ScrollView horizontal>
        <View style={{ paddingVertical: 8, minWidth: "100%" }}>
          {lines.map((line, idx) => {
            const added = line.startsWith("+") && !line.startsWith("+++");
            const removed = line.startsWith("-") && !line.startsWith("---");
            const hunk = line.startsWith("@@");
            const color = added
              ? theme.colors.statusSuccess
              : removed
                ? theme.colors.statusDanger
                : hunk
                  ? theme.colors.accent
                  : theme.colors.foreground;
            return (
              <View
                key={idx}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 1,
                }}
              >
                <Text
                  selectable
                  style={{
                    color,
                    fontFamily: "monospace",
                    fontSize: 12,
                    lineHeight: 17,
                  }}
                >
                  {line}
                </Text>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}
