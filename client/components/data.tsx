import type { PluginTheme } from "@getpaseo/plugin";
import type { Value } from "../../shared/core/types";
import { Icon, ScrollView as PanelAwareScrollView, copyText, useToast } from "@getpaseo/plugin/client/react-native";
import { InlineMarkdown } from "../markdown";
import React, { useCallback, useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, type ScrollView as RNScrollView } from "react-native";
import { calendarLayout, calendarStats, dayLabel, readDays } from "../../shared/logic/calendarMath";
import { funnelStages, intensity, percentages, pieSlices, trendChange, trendLabel, valueRange } from "../../shared/logic/chartMath";
import { barChart, barChartHeight, gaugeBody, gaugeHeight, inkOn, lineChart, luminance, radarChart, radarChartHeight, scatterChart, sequentialColor, sparklineBody, rectSvg, SERIES_DARK, SERIES_LIGHT, squareSvg, type ChartRender, type Readout } from "../../shared/logic/svg-chart";
import { SYNTAX_DARK, SYNTAX_LIGHT, highlight, highlightLines, languageOf, type Token, type TokenKind } from "../../shared/logic/highlight";
import { buildTree, defaultExpanded, diffLineKinds, stepStatus, timelineEntries, visibleRows } from "../../shared/logic/content-model";
import {
  addMonths,
  dayKey,
  firstWeekday,
  initialMonth,
  localToday,
  monthKey,
  monthWeeks,
  parseEvents,
  parseMonth,
  weekdayLabels,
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
import { InTableContext, propsKey, toneColor, usePersistedState, useSeededState, useUiRuntime } from "../runtime";
import { hasOwnNumber } from "../../shared/logic/reply";
import { cellText, nextSort, numericColumns, sortedOrder, type SortDirection } from "../../shared/logic/table-logic";
import { useItemFeedback } from "./feedback";

export function Table({ props }: { props: Props }) {
  const { theme, compact } = useUiRuntime();
  // A column is a name, or {key, label}: rows that are objects are read by the key.
  const columnSpecs = list(props.columns).map((col) => {
    const rec = asRecord(col);
    return rec ? { key: text(rec.key ?? rec.label), label: text(rec.label ?? rec.key) } : { key: text(col), label: text(col) };
  });
  const columns = columnSpecs.map((col) => col.label);
  const rawRows = list(props.rows);
  const feedback = useItemFeedback(`table:${propsKey(props.rows)}`, { comments: props.comments === true, editable: false });
  const [sort, setSort] = useState<{ column: number; direction: SortDirection } | null>(null);
  // Native sizes flex cells from each row's content, so columns get an explicit width.
  const [viewport, setViewport] = useState<number | null>(null);
  const available = (viewport ?? 0) - StyleSheet.hairlineWidth * 2;
  const columnWidth = Math.max(110, available / Math.max(1, columns.length));

  const rows = useMemo(
    () =>
      rawRows.map((row) => {
        const rec = asRecord(row);
        return Array.isArray(row) ? row : rec ? columnSpecs.map((c) => rec[c.key] ?? null) : [row];
      }),
    // columnSpecs follows props.columns.
    [rawRows, props.columns],
  );
  const isText = (value: unknown) => !isNode(value as Value);
  const numeric = useMemo(() => numericColumns(rows, columns.length, isText), [rows, columns.length]);
  const order = useMemo(
    () => (sort === null ? rows.map((_, i) => i) : sortedOrder(rows, sort.column, sort.direction, numeric[sort.column] ?? false, isText)),
    [rows, sort, numeric],
  );
  // Sorting only makes sense with more than one row.
  const sortable = rows.length > 1;

  return (
    <InTableContext.Provider value={true}>
      <PanelAwareScrollView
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
            {columns.map((col, idx) => {
              const sorted = sort?.column === idx ? sort.direction : null;
              const right = numeric[idx] === true;
              return (
                <Pressable
                  key={`${col}:${idx}`}
                  disabled={!sortable}
                  accessibilityRole={sortable ? "button" : undefined}
                  accessibilityLabel={sortable ? `Sort by ${col}${sorted ? `, sorted ${sorted === "asc" ? "ascending" : "descending"}` : ""}` : undefined}
                  onPress={() => setSort((current) => nextSort(current, idx))}
                  style={{
                    width: columnWidth,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    flexDirection: right ? "row-reverse" : "row",
                    alignItems: "center",
                    gap: 4,
                  }}
                >
                  <Text style={{ color: sorted ? theme.colors.foreground : theme.colors.foregroundMuted, fontSize: 12, fontWeight: "600", textAlign: right ? "right" : "left", flexShrink: 1 }}>
                    {col}
                  </Text>
                  {sorted ? <Icon name={sorted === "asc" ? "ArrowUp" : "ArrowDown"} size={12} color={theme.colors.foreground} /> : null}
                </Pressable>
              );
            })}
          </View>
          {order.map((rIdx, position) => {
            const cells = rows[rIdx]!;
            const first = isNode(cells[0] as Value) ? "" : text(cells[0] as Value);
            // Comments stay with their row however it's sorted: keyed by its place in the spec.
            const controls = feedback.controls(rIdx, `row ${rIdx + 1}${first ? ` (${first})` : ""}`, {});
            return (
              <View
                key={rIdx}
                style={{
                  borderTopWidth: position === 0 ? 0 : StyleSheet.hairlineWidth,
                  borderTopColor: theme.colors.border,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
                  {columns.map((_, cIdx) => {
                    const cell = cells[cIdx] as Value;
                    const right = numeric[cIdx] === true;
                    return (
                      <View key={cIdx} style={{ width: columnWidth, paddingHorizontal: 10, paddingVertical: 8 }}>
                        {isNode(cell) ? (
                          <RenderNode node={cell} />
                        ) : (
                          <Text
                            selectable
                            style={{
                              color: theme.colors.foreground,
                              fontSize: 12.5,
                              textAlign: right ? "right" : "left",
                              ...(right ? { fontVariant: ["tabular-nums"] as const } : {}),
                            }}
                          >
                            {cellText(cell)}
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
      </PanelAwareScrollView>
    </InTableContext.Provider>
  );
}

interface ParsedSeries {
  name: string;
  values: (number | null)[];
  /** A status tone the spec gave this series (`{values, tone: "bad"}`); null for an ordinary series. */
  tone: Tone | null;
}

/**
 * A chart's series: a plain list is one series; an object names them, each a list or
 * `{values, tone}`. Only a tone the spec gives sticks: status colours mean status, so ordinary
 * series take the categorical palette in order instead.
 */
function parseChartSeries(raw: unknown): ParsedSeries[] {
  if (Array.isArray(raw)) return [{ name: "Value", values: raw.map((v) => finiteNumber(v)), tone: null }];
  if (!isObject(raw)) return [];
  return Object.entries(raw).map(([name, entry]) => {
    if (Array.isArray(entry)) return { name, values: entry.map((v) => finiteNumber(v)), tone: null };
    if (isObject(entry) && Array.isArray(entry.values)) {
      const given = entry.tone === undefined ? null : tone(entry.tone as never);
      return { name, values: entry.values.map((v) => finiteNumber(v)), tone: given === "neutral" ? null : given };
    }
    return { name, values: [], tone: null };
  });
}

export function Chart({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const { palette } = useChartTheme();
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

  if (chartType === "funnel") return <FunnelChart labels={labels} values={series[0]!.values} unit={unit} />;
  if (chartType === "heatmap") return <HeatmapChart labels={labels} series={series} unit={unit} />;

  if (chartType === "pie") {
    // Shares as bars: lengths compare better than slices' angles.
    const slices = pieSlices(labels, series[0]!.values, 8);
    const shares = percentages(slices.map((slice) => slice.value));
    return (
      <View style={{ gap: 8 }}>
        {slices.map((slice, idx) => (
          <View key={`${slice.label}:${idx}`} style={{ gap: 4 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
              <Text style={{ color: theme.colors.foreground, fontSize: 12.5, flex: 1 }}>{slice.label}</Text>
              <Text style={{ color: theme.colors.foreground, fontSize: 12, fontVariant: ["tabular-nums"] }}>
                {fmtVal(slice.value)} <Text style={{ color: theme.colors.foregroundMuted }}>({shares[idx] ?? 0}%)</Text>
              </Text>
            </View>
            <View style={{ height: 10, borderRadius: 4, backgroundColor: theme.colors.surface2, overflow: "hidden" }}>
              <View
                style={{
                  width: `${Math.max(1, Math.min(100, shares[idx] ?? 0))}%`,
                  height: "100%",
                  backgroundColor: palette[0],
                  borderTopRightRadius: 4,
                  borderBottomRightRadius: 4,
                }}
              />
            </View>
          </View>
        ))}
      </View>
    );
  }

  // "bar", and any type this doesn't know.
  return <SvgBarChart labels={labels} series={series} unit={unit} stacked={stacked} />;
}

/** Chart height: 40% of the width, so wide screens don't flatten the lines, kept between 200 and 320 px. */
function lineChartHeight(width: number): number {
  return Math.round(Math.min(320, Math.max(200, width * 0.4)));
}

/** React's own createElement, for DOM elements react-native-web passes through (the web's SVG). */
const domElement = React.createElement as unknown as (type: string, props: Record<string, unknown>) => React.ReactElement;

/** The theme's chart colours: series in fixed order, light or dark steps by the surface, and the inks. */
/** Syntax colours for this theme, light or dark by its surface as the charts decide. */
function useSyntaxColors() {
  const { theme } = useUiRuntime();
  const surfaceLight = luminance(theme.colors.surface1);
  const dark = surfaceLight !== null ? surfaceLight < 0.4 : (luminance(theme.colors.foreground) ?? 0) > 0.5;
  return (kind: TokenKind) => (kind === "plain" ? theme.colors.foreground : (dark ? SYNTAX_DARK : SYNTAX_LIGHT)[kind]);
}

/** Coloured tokens as nested Text, so a line stays one selectable run. */
function TokenText({ tokens, color }: { tokens: readonly Token[]; color: (kind: TokenKind) => string }) {
  return (
    <>
      {tokens.map((token, index) => (
        <Text key={index} style={{ color: color(token.kind), fontStyle: token.kind === "comment" ? "italic" : "normal" }}>
          {token.text}
        </Text>
      ))}
    </>
  );
}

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

/**
 * The series a chart draws. Each takes the categorical slot of its position (so a filter never
 * repaints the rest), or its status colour when the spec gave it a tone. Past the palette, series
 * aren't drawn rather than repainted.
 */
function colouredSeries(series: readonly ParsedSeries[], palette: readonly string[], theme: PluginTheme) {
  return series.slice(0, palette.length).map((s, idx) => ({
    name: s.name,
    values: s.values,
    color: s.tone !== null ? toneColor(theme, s.tone) : palette[idx]!,
  }));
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
  table,
}: {
  build(width: number, height: number): ChartRender | null;
  heightFor?(width: number): number;
  legend?: React.ReactNode;
  accessibilityLabel: string;
  /** The numbers behind the chart, shown on request: identity is never colour alone. */
  table?: ChartTable;
}) {
  const { theme } = useUiRuntime();
  const [showData, setShowData] = useState(false);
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
      {table ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showData }}
          onPress={() => setShowData((open) => !open)}
          hitSlop={8}
          style={{ alignSelf: "flex-end", flexDirection: "row", alignItems: "center", gap: 4 }}
        >
          <Icon name="Table" size={12} color={theme.colors.foregroundMuted} />
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>{showData ? "Hide data" : "Show data"}</Text>
        </Pressable>
      ) : null}
      {table && showData ? <Table props={{ columns: table.columns, rows: table.rows }} /> : null}
    </View>
  );
}

/** A chart's numbers as a table: a column for the labels, one per series. */
interface ChartTable {
  columns: string[];
  rows: string[][];
}

function chartTable(labelHeader: string, labels: readonly string[], series: readonly { name: string; values: readonly (number | null)[] }[], format: (v: number) => string): ChartTable {
  return {
    columns: [labelHeader, ...series.map((s) => s.name)],
    rows: labels.map((label, i) => [label, ...series.map((s) => (s.values[i] === null || s.values[i] === undefined ? "—" : format(s.values[i]!)))]),
  };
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
  const { palette, inks, theme } = useChartTheme();
  const drawn = useMemo(() => colouredSeries(series, palette, theme), [series, palette, theme]);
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
      table={chartTable("", labels, drawn, format)}
      accessibilityLabel={`${stacked ? "Stacked bar" : "Bar"} chart of ${drawn.map((s) => s.name).join(", ")} across ${labels.length} categories`}
    />
  );
}

/** Scatter (the labels are the x values) and radar charts: one frame each, read out by nearest dot or spoke. */
function SvgPointChart({ kind, labels, series, unit }: { kind: "scatter" | "radar"; labels: string[]; series: ParsedSeries[]; unit: string }) {
  const { palette, inks, theme } = useChartTheme();
  const drawn = useMemo(() => colouredSeries(series, palette, theme), [series, palette, theme]);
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
      table={chartTable(kind === "scatter" ? "x" : "", labels, drawn, format)}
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
  const { palette, inks, theme } = useChartTheme();
  const drawn = useMemo(() => colouredSeries(series, palette, theme), [series, palette, theme]);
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
      table={chartTable("", labels, drawn, format)}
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

/**
 * A funnel: each stage's bar against the widest, its count and share of the first, and between
 * stages how many went on to the next.
 */
function FunnelChart({ labels, values, unit }: { labels: string[]; values: (number | null)[]; unit: string }) {
  const { theme, palette } = useChartTheme();
  const stages = funnelStages(labels, values);
  const fmt = (v: number) => (unit ? `${formatNumber(v)} ${unit}` : formatNumber(v));
  const pct = (ratio: number) => `${formatNumber(Math.round(ratio * 1000) / 10)}%`;
  if (stages.length === 0) return <ErrorLine message="Funnel has no stage values" />;
  return (
    <View style={{ gap: 2 }}>
      {stages.map((stage, idx) => (
        <View key={`${stage.label}:${idx}`} style={{ gap: 2 }}>
          {stage.ofPrevious !== null ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5, paddingLeft: 2 }}>
              ↓ {pct(stage.ofPrevious)} continued · {pct(1 - stage.ofPrevious)} dropped
            </Text>
          ) : null}
          <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
            <Text style={{ color: theme.colors.foreground, fontSize: 12.5, flex: 1 }}>{stage.label}</Text>
            <Text style={{ color: theme.colors.foreground, fontSize: 12, fontVariant: ["tabular-nums"] }}>
              {fmt(stage.value)}
              {stage.ofFirst !== null && idx > 0 ? (
                <Text style={{ color: theme.colors.foregroundMuted }}> · {pct(stage.ofFirst)} of first</Text>
              ) : null}
            </Text>
          </View>
          <View style={{ height: 12, borderRadius: 4, backgroundColor: theme.colors.surface2, overflow: "hidden" }}>
            <View
              style={{
                width: `${Math.max(1, stage.width * 100)}%`,
                height: "100%",
                borderTopRightRadius: 4,
                borderBottomRightRadius: 4,
                backgroundColor: palette[0],
              }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * A heatmap: a row per series, a column per label, each cell a step of one hue from the surface
 * (sequential: more is darker on light themes, brighter on dark) with its number in whichever ink
 * reads on it, and a legend from the lowest to the highest value. Wide grids scroll sideways in
 * Paseo's own scroller, so on a phone the swipe doesn't open the sidebar.
 */
function HeatmapChart({ labels, series, unit }: { labels: string[]; series: ParsedSeries[]; unit: string }) {
  const { theme, palette } = useChartTheme();
  const [room, setRoom] = useState(0);
  const values = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const range = valueRange(values) ?? { min: 0, max: 1 };
  const hue = palette[0]!;
  const surface = theme.colors.surface1;
  const rowLabel = Math.min(110, Math.max(36, Math.max(...series.map((s) => s.name.length)) * 7 + 8));
  const cell = Math.max(34, Math.floor((room - rowLabel - 4) / Math.max(1, labels.length)) - 3);
  const fill = (v: number) => sequentialColor(surface, hue, intensity(v, range.min, range.max));
  const fmt = (v: number) => formatNumber(v);

  return (
    <View style={{ gap: 8 }} onLayout={(event) => setRoom(event.nativeEvent.layout.width)}>
      <PanelAwareScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ gap: 3 }}>
          <View style={{ flexDirection: "row", gap: 3, paddingLeft: rowLabel + 4 }}>
            {labels.map((label, idx) => (
              <Text key={idx} numberOfLines={1} style={{ width: cell, textAlign: "center", color: theme.colors.foregroundMuted, fontSize: 11 }}>
                {label}
              </Text>
            ))}
          </View>
          {series.map((row, rIdx) => (
            <View key={rIdx} style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
              <Text numberOfLines={1} style={{ width: rowLabel, paddingRight: 4, textAlign: "right", color: theme.colors.foregroundMuted, fontSize: 11.5 }}>
                {row.name}
              </Text>
              {labels.map((_, cIdx) => {
                const v = row.values[cIdx];
                const missing = v === null || v === undefined;
                const bg = missing ? "transparent" : fill(v);
                return (
                  <View
                    key={cIdx}
                    accessibilityLabel={`${row.name}, ${labels[cIdx]}: ${missing ? "no value" : fmt(v)}`}
                    style={{
                      width: cell,
                      height: 28,
                      borderRadius: 4,
                      backgroundColor: bg,
                      borderWidth: missing ? StyleSheet.hairlineWidth : 0,
                      borderColor: theme.colors.border,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ color: missing ? theme.colors.foregroundMuted : inkOn(bg, "#191919", "#ffffff"), fontSize: 11, fontVariant: ["tabular-nums"] }}>
                      {missing ? "–" : fmt(v)}
                    </Text>
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </PanelAwareScrollView>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11, fontVariant: ["tabular-nums"] }}>{fmt(range.min)}</Text>
        <View style={{ flexDirection: "row", gap: 2 }}>
          {[0, 0.25, 0.5, 0.75, 1].map((step) => (
            <View key={step} style={{ width: 18, height: 8, borderRadius: 2, backgroundColor: sequentialColor(surface, hue, step) }} />
          ))}
        </View>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11, fontVariant: ["tabular-nums"] }}>
          {fmt(range.max)}
          {unit ? ` ${unit}` : ""}
        </Text>
      </View>
    </View>
  );
}

/**
 * An SVG of `body` at width × height: DOM SVG on the web, the plugin Icon on a phone (a width ×
 * width square clipped to the height, which must not exceed the width).
 */
function SvgBox({ body, width, height }: { body: string; width: number; height: number }) {
  if (Platform.OS === "web") {
    return domElement("div", { style: { width, height }, dangerouslySetInnerHTML: { __html: rectSvg(body, width, height) } });
  }
  return (
    <View style={{ width, height, overflow: "hidden" }}>
      <Icon icon={{ svg: squareSvg(body, width) }} size={width} />
    </View>
  );
}

export function Sparkline({ props }: { props: Props }) {
  const { theme, inks, palette } = useChartTheme();
  const values = list(props.values)
    .map((v) => finiteNumber(v))
    .filter((v): v is number => v !== null);
  const t = tone(props.tone);
  const label = optionalText(props.label);
  const unit = optionalText(props.unit);
  // A trend is identity, not status: the first series colour unless a tone says otherwise.
  const color = t === "neutral" || t === "info" ? palette[0]! : toneColor(theme, t);
  if (values.length === 0) return null;
  const width = Math.round(Math.min(140, Math.max(64, values.length * 7)));
  const height = 26;
  const last = values[values.length - 1]!;
  const change = trendChange(values);
  const arrow = change === null ? "" : change.direction === "up" ? "↑" : change.direction === "down" ? "↓" : "→";

  return (
    <View
      style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 8, rowGap: 2 }}
      accessible
      accessibilityLabel={`${label ? `${label}: ` : ""}${trendLabel(values)}${unit ? ` ${unit}` : ""}`}
    >
      {label ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{label}</Text> : null}
      <SvgBox body={sparklineBody(values, width, height, color, inks.surface)} width={width} height={height} />
      <Text style={{ color: theme.colors.foreground, fontSize: 12.5, fontWeight: "600", fontVariant: ["tabular-nums"] }}>
        {formatNumber(last)}
        {unit ? <Text style={{ fontWeight: "400", color: theme.colors.foregroundMuted }}> {unit}</Text> : null}
      </Text>
      {change !== null ? (
        // The change in the muted ink: whether up is good depends on what is measured.
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontVariant: ["tabular-nums"] }}>
          {arrow} {change.direction === "flat" ? "flat" : change.percent === null ? change.direction : `${formatNumber(change.percent)}%`}
        </Text>
      ) : null}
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
        {label ? <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 12.5 }}>{label}</Text> : <View />}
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
  const { theme, inks } = useChartTheme();
  const value = finiteNumber(props.value) ?? 0;
  const min = finiteNumber(props.min) ?? 0;
  const max = finiteNumber(props.max) ?? 100;
  const label = optionalText(props.label);
  const unit = optionalText(props.unit);
  const format = (v: number) => (unit ? `${formatNumber(v)} ${unit}` : formatNumber(v));
  const t = tone(props.tone);
  const color = toneColor(theme, t === "neutral" ? "info" : t);
  const [room, setRoom] = useState(0);
  // A dial reads at a glance; past 200px it only takes room from what is beside it.
  const width = Math.min(200, Math.floor(room));

  return (
    <View
      onLayout={(event) => setRoom(event.nativeEvent.layout.width - 24)}
      style={{
        borderRadius: 10,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        padding: 12,
        gap: 6,
        alignItems: "center",
      }}
      accessibilityLabel={`${label ?? "Gauge"}: ${format(value)}, on a range of ${format(min)} to ${format(max)}`}
    >
      {label ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, alignSelf: "flex-start" }}>{label}</Text>
      ) : null}
      {width > 60 ? (
        <SvgBox
          body={gaugeBody({ value, min, max, width, color, inks: { ...inks, surface: theme.colors.surface2 }, format })}
          width={width}
          height={gaugeHeight(width)}
        />
      ) : null}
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
  const { palette } = useChartTheme();
  // A part's tone is its status colour; parts without one take the categorical slots in order.
  const partColor = (part: { tone: Tone }, idx: number) =>
    part.tone === "neutral" ? palette[idx % palette.length]! : toneColor(theme, part.tone);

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
          return (
            <View
              key={idx}
              style={{
                flex: Math.max(1, shares[idx] ?? 1),
                backgroundColor: partColor(part, idx),
              }}
            />
          );
        })}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        {parts.map((part, idx) => {
          return (
            <View key={idx} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: partColor(part, idx) }} />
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
        const status = stepStatus(text(obj.status));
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
              }}
            >
              {/* The status shows as a mark too, not only as colour. */}
              {status === "done" ? (
                <Icon name="Check" size={12} color={color} />
              ) : status === "blocked" ? (
                <Icon name="X" size={12} color={color} />
              ) : (
                <Text style={{ color, fontSize: 11, fontWeight: "700" }}>{idx + 1}</Text>
              )}
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              {/* As tall as the circle beside it, so a one-line title sits on its centre. */}
              <View style={{ minHeight: 22, justifyContent: "center" }}>
                <Text selectable style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>
                  {title}
                </Text>
              </View>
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
  const [month, setMonth] = useSeededState(startMonth);

  // The week starts where the reader's does (Sunday in the US, Monday in most of Europe).
  const firstDay = useMemo(() => firstWeekday(Intl.DateTimeFormat().resolvedOptions().locale), []);
  const dayNames = useMemo(() => weekdayLabels(firstDay), [firstDay]);
  const weeks = useMemo(() => monthWeeks(month, firstDay), [month, firstDay]);
  // A day tapped to list all its events, when it has more than the cell shows.
  const [openDay, setOpenDay] = useState<string | null>(null);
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
        <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 13.5, fontWeight: "600" }}>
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
      <View style={{ flexDirection: "row", gap: 4 }}>
        {dayNames.map((name, idx) => (
          <Text key={idx} style={{ flex: 1, textAlign: "center", color: theme.colors.foregroundMuted, fontSize: 10.5 }}>
            {name}
          </Text>
        ))}
      </View>
      {weeks.map((week, wIdx) => (
        <View key={wIdx} style={{ flexDirection: "row", gap: 4 }}>
          {week.map((day, dIdx) => {
            const key = day === null ? "" : dayKey({ ...month, day });
            const dayEvents = key ? byDay.get(key) ?? [] : [];
            const more = dayEvents.length - 2;
            return (
              <Pressable
                key={dIdx}
                disabled={more <= 0}
                onPress={() => setOpenDay((open) => (open === key ? null : key))}
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: 6,
                  padding: 4,
                  backgroundColor: day === null ? "transparent" : theme.colors.surface1,
                  borderWidth: openDay === key && key !== "" ? 1.5 : StyleSheet.hairlineWidth,
                  borderColor: openDay === key && key !== "" ? theme.colors.accent : theme.colors.border,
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
                {more > 0 ? (
                  <Text style={{ color: theme.colors.accent, fontSize: 10, fontWeight: "600" }}>+{more}</Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ))}
      {openDay !== null && (byDay.get(openDay)?.length ?? 0) > 0 ? (
        <View style={{ gap: 3, paddingTop: 2 }}>
          <Text style={{ color: theme.colors.foreground, fontSize: 12, fontWeight: "600" }}>{openDay}</Text>
          {(byDay.get(openDay) ?? []).map((ev, idx) => (
            <Text key={idx} style={{ color: toneColor(theme, ev.tone), fontSize: 12 }}>
              {ev.title}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function CalendarHeatmap({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const { values } = useMemo(() => readDays(props.days), [props.days]);
  const label = optionalText(props.label);
  // The cells' colour: the tone asked for, else the accent.
  const cellTone = tone(props.tone);
  const fill = cellTone === "neutral" ? theme.colors.accent : toneColor(theme, cellTone);
  const stats = useMemo(() => calendarStats(values), [values]);
  const days = [...values.keys()].sort((a, b) => a - b);
  if (days.length === 0) return <ErrorLine message="CalendarHeatmap has no valid dates" />;
  const first = days[0]!;
  const last = Math.max(first + 28, days[days.length - 1]!);
  const layout = calendarLayout(first, last);
  // A year at most: the latest 53 weeks, so the newest days are the ones kept.
  const shift = Math.max(0, layout.weeks - 53);
  const peakVal = stats.peak?.value ?? 1;

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 12.5, fontWeight: "500" }}>
          {label ?? "Activity"}
        </Text>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>
          {formatNumber(stats.total)} total · {stats.active} active days
          {stats.peak ? ` · peak ${formatNumber(stats.peak.value)} (${dayLabel(stats.peak.day)})` : ""}
        </Text>
      </View>
      <ScrollView horizontal>
        <View style={{ gap: 3 }}>
          {/* Month names over the column each month starts in: 11px cells and 3px gaps. */}
          <View style={{ height: 13 }}>
            {layout.months
              .filter((m) => m.week >= shift)
              .map((m) => (
                <Text
                  key={m.week}
                  style={{ position: "absolute", left: (m.week - shift) * 14, color: theme.colors.foregroundMuted, fontSize: 10 }}
                >
                  {m.label}
                </Text>
              ))}
          </View>
          <View style={{ flexDirection: "row", gap: 3 }}>
            {Array.from({ length: Math.min(53, layout.weeks) }, (_, i) => i + shift).map((w) => (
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
                        backgroundColor: active ? fill : theme.colors.surface2,
                        opacity: active ? Math.max(0.25, Math.min(1, val / peakVal)) : 0.4,
                      }}
                    />
                  );
                })}
              </View>
            ))}
          </View>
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
  const color = useSyntaxColors();
  const tokens = useMemo(() => highlight(code, languageOf(language)), [code, language]);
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
      <TokenText tokens={tokens} color={color} />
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
        <Text style={{ flexShrink: 1, color: theme.colors.foregroundMuted, fontSize: 11, fontFamily: "monospace" }}>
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
  const color = useSyntaxColors();
  const source = typeof props.code === "string" ? props.code : "";
  // The language named, else the file's extension.
  const tokenLines = useMemo(
    () => highlightLines(source, languageOf(optionalText(props.language) ?? filePath)),
    [source, props.language, filePath],
  );
  // The file is read on the daemon: until it arrives `code` is null, and a failure comes as `error`.
  if (typeof props.error === "string") return <ErrorLine message={`${filePath}: ${props.error}`} />;
  if (props.code === null || props.code === undefined) {
    return (
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontFamily: "monospace" }}>
        Loading {filePath}…
      </Text>
    );
  }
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
        <Text style={{ flexShrink: 1, color: theme.colors.accent, fontSize: 11.5, fontFamily: "monospace" }}>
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
                <TokenText tokens={tokenLines[idx] ?? [{ kind: "plain", text: line }]} color={color} />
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
  const kinds = diffLineKinds(lines);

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
            const kind = kinds[idx];
            const color =
              kind === "added"
                ? theme.colors.statusSuccess
                : kind === "removed"
                  ? theme.colors.statusDanger
                  : kind === "hunk"
                    ? theme.colors.accent
                    : kind === "header"
                      ? theme.colors.foregroundMuted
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
