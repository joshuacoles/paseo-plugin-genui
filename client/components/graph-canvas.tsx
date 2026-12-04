// Vendored from paseo-jj (client/graph-canvas.tsx at 164c329), changed only to take the commit
// fields it reads (GraphCommit) instead of paseo-jj's Commit, and the colour behind it (a card,
// not the panel). Keep in step with that file.
import type { PluginTheme } from "@getpaseo/plugin";
import { memo, type ReactElement } from "react";
import { View, type ViewStyle } from "react-native";
import type { GraphLayout } from "../../shared/core/jj-graph";

/** What the canvas reads of a commit. */
export interface GraphCommit {
  readonly immutable: boolean;
  readonly conflict: boolean;
  readonly divergent: boolean;
  readonly empty: boolean;
  /** This checkout's working copy. */
  readonly current: boolean;
  /** Working copies (workspaces) on it, this one included. */
  readonly workingCopies: readonly string[];
  readonly bookmarks: readonly string[];
}

export interface GraphMetrics {
  readonly laneWidth: number;
  readonly rowHeight: number;
  /** Left inset before the first lane. */
  readonly inset: number;
  /** Space between disconnected groups of commits, as `jj log` leaves a blank line. */
  readonly groupGap: number;
}

/** Top of a row, counting the gaps before its group. */
export function rowTop(row: number, group: number, metrics: GraphMetrics): number {
  return row * metrics.rowHeight + group * metrics.groupGap;
}

const STROKE = 1.5;
const DOT = 9;
const HALO = 2;

export function graphWidth(lanes: number, metrics: GraphMetrics): number {
  return metrics.inset * 2 + Math.max(lanes - 1, 0) * metrics.laneWidth + DOT;
}

interface GraphCanvasProps {
  readonly layout: GraphLayout;
  readonly commits: readonly GraphCommit[];
  /** The colour the graph sits on: node halos are drawn in it to cut the edges around a node. */
  readonly background: string;
  readonly metrics: GraphMetrics;
  readonly theme: PluginTheme;
  /** Rows drawn emphasised: the selection or hover, and rewritten copies of the same change. */
  readonly hot: ReadonlySet<number>;
}

function GraphCanvasImpl({ layout, commits, metrics, theme, hot, background }: GraphCanvasProps) {
  const x = (lane: number) => metrics.inset + DOT / 2 + lane * metrics.laneWidth;
  const y = (row: number) => rowTop(row, layout.nodes[row].group, metrics) + metrics.rowHeight / 2;
  const radius = metrics.rowHeight / 2;
  const { colors } = theme;

  // Mutable work reads as the foreground of the graph; immutable history recedes.
  // An edge takes its child's look.
  const strokeColor = (row: number) => (commits[row].immutable ? colors.foregroundMuted : colors.accent);
  const strokeOpacity = (row: number) => (commits[row].immutable ? 0.5 : 0.7);

  const shapes: ReactElement[] = [];
  layout.edges.forEach((edge, index) => {
    const x1 = x(edge.fromLane);
    const xv = x(edge.viaLane);
    const x2 = x(edge.toLane);
    const y1 = y(edge.fromRow);
    const y2 = y(edge.toRow);
    const base: ViewStyle = { position: "absolute", borderColor: strokeColor(edge.fromRow), opacity: strokeOpacity(edge.fromRow) };
    const key = `e${index}`;

    // Bend out of the child into the travel lane, at the child's row.
    const bendsOut = xv !== x1;
    // Bend from the travel lane into the parent, at the parent's row.
    const bendsIn = xv !== x2;
    // An edge bending at both ends is two boxes meeting halfway, so the translucent stroke never
    // overlaps itself.
    const middle = (y1 + y2) / 2;
    const outBottom = bendsIn ? middle : y2;
    const inTop = bendsOut ? middle : y1;

    if (bendsOut) {
      const right = xv > x1;
      shapes.push(
        <View
          key={`${key}o`}
          style={{
            ...base,
            top: y1 - STROKE / 2,
            height: outBottom - y1 + STROKE / 2,
            left: right ? x1 : xv - STROKE / 2,
            width: Math.abs(xv - x1) + STROKE / 2,
            borderTopWidth: STROKE,
            ...(right
              ? { borderRightWidth: STROKE, borderTopRightRadius: radius }
              : { borderLeftWidth: STROKE, borderTopLeftRadius: radius }),
          }}
        />,
      );
    }
    if (bendsIn) {
      const right = x2 > xv;
      shapes.push(
        <View
          key={`${key}i`}
          style={{
            ...base,
            top: inTop,
            height: y2 - inTop + STROKE / 2,
            left: right ? xv - STROKE / 2 : x2,
            width: Math.abs(x2 - xv) + STROKE / 2,
            borderBottomWidth: STROKE,
            ...(right
              ? { borderLeftWidth: STROKE, borderBottomLeftRadius: radius }
              : { borderRightWidth: STROKE, borderBottomRightRadius: radius }),
          }}
        />,
      );
    }
    if (!bendsOut && !bendsIn) {
      shapes.push(
        <View key={key} style={{ ...base, left: x1 - STROKE / 2, top: y1, width: STROKE, height: y2 - y1, backgroundColor: strokeColor(edge.fromRow) }} />,
      );
    }
  });

  layout.nodes.forEach((node, row) => {
    const commit = commits[row];
    const cx = x(node.lane);
    const cy = y(row);
    if (node.elidedLane !== null) {
      // History continues outside the view: a dotted run, as jj prints `~`. Beside a shown parent's
      // edge, it first bends out into its own lane, which is held free down to the next row.
      const sx = x(node.elidedLane);
      const bends = sx !== cx;
      if (bends) {
        shapes.push(
          <View
            key={`es${row}`}
            style={{
              position: "absolute",
              top: cy - STROKE / 2,
              height: radius + STROKE / 2,
              left: cx,
              width: sx - cx + STROKE / 2,
              borderTopWidth: STROKE,
              borderRightWidth: STROKE,
              borderTopRightRadius: radius,
              borderColor: strokeColor(row),
              opacity: strokeOpacity(row),
            }}
          />,
        );
      }
      const start = bends ? cy + radius + 3 : cy + DOT / 2 + 3;
      const end = bends ? cy + metrics.rowHeight - DOT / 2 : cy + radius + 2;
      for (let dot = 0; start + dot * 4 + 2 <= end; dot++) {
        shapes.push(
          <View
            key={`el${row}-${dot}`}
            style={{
              position: "absolute",
              left: sx - 1,
              top: start + dot * 4,
              width: 2,
              height: 2,
              borderRadius: 1,
              backgroundColor: colors.foregroundMuted,
              opacity: 0.6,
            }}
          />,
        );
      }
    }

    const fill = commit.conflict
      ? colors.statusDanger
      : commit.divergent
        ? colors.statusWarning
        : commit.immutable
          ? colors.foregroundMuted
          : colors.accent;
    const otherWorkingCopy = commit.workingCopies.length > 0 && !commit.current;
    const hollow = otherWorkingCopy || (commit.empty && !commit.current);
    const ring = otherWorkingCopy ? colors.statusSuccess : fill;
    const size = DOT + HALO * 2;
    const isHot = hot.has(row);

    if (commit.current || isHot) {
      const outer = size + 6;
      shapes.push(
        <View
          key={`r${row}`}
          style={{
            position: "absolute",
            left: cx - outer / 2,
            top: cy - outer / 2,
            width: outer,
            height: outer,
            borderRadius: outer / 2,
            borderWidth: STROKE,
            borderColor: isHot ? colors.statusWarning : colors.accent,
          }}
        />,
      );
    }
    // The halo, in the background color, cuts the edges around the node.
    shapes.push(
      <View
        key={`n${row}`}
        style={{
          position: "absolute",
          left: cx - size / 2,
          top: cy - size / 2,
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: HALO,
          borderColor: background,
          backgroundColor: hollow ? background : fill,
        }}
      >
        {hollow ? <View style={{ flex: 1, borderRadius: DOT / 2, borderWidth: STROKE, borderColor: ring }} /> : null}
      </View>,
    );
    // Bookmarked commits are tips: an ink ring, as the tracker draws branch tips.
    if (commit.bookmarks.length > 0 && !commit.current) {
      shapes.push(
        <View
          key={`t${row}`}
          style={{
            position: "absolute",
            left: cx - size / 2 + HALO - 1,
            top: cy - size / 2 + HALO - 1,
            width: DOT + 2,
            height: DOT + 2,
            borderRadius: (DOT + 2) / 2,
            borderWidth: 1,
            borderColor: colors.foreground,
          }}
        />,
      );
    }
  });

  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: graphWidth(layout.lanes, metrics), height: commits.length * metrics.rowHeight + (layout.groups - 1) * metrics.groupGap }}>
      {shapes}
    </View>
  );
}

export const GraphCanvas = memo(GraphCanvasImpl);
