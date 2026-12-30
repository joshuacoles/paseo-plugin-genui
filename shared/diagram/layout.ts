import type { Direction, Flowchart, FlowEdge, FlowNode } from "./flowchart";
import type { ArrowHead, MessageStyle, NotePlacement, SequenceDiagram } from "./sequence";

/**
 * Layered layout for a flowchart, computed here rather than in the renderer so
 * the geometry can be tested without mounting anything. React Native has no SVG,
 * so the renderer places plain Views at these coordinates and draws edges as
 * orthogonal segments.
 */

export interface LaidOutNode extends FlowNode {
  layer: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Segment {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LaidOutEdge extends FlowEdge {
  segments: Segment[];
  /** Where the arrowhead sits and which way it points. */
  arrowAt: { x: number; y: number; direction: "up" | "down" | "left" | "right" } | null;
  labelAt: { x: number; y: number } | null;
}

export interface FlowLayout {
  direction: Direction;
  nodes: LaidOutNode[];
  edges: LaidOutEdge[];
  width: number;
  height: number;
}

const CHAR_WIDTH = 7.1;
const NODE_FONT = 12;
const LINE_HEIGHT = 17;
const PADDING_X = 14;
const PADDING_Y = 10;
const MIN_WIDTH = 56;
const LAYER_GAP = 56;
const NODE_GAP = 22;
const LINE = 1.5;
/** Breadth reserved for each lane an edge that skips a layer runs through. */
const LANE_GAP = 26;

export function measureNode(node: FlowNode): { width: number; height: number } {
  const lines = node.label.split("\n");
  const longest = Math.max(...lines.map((line) => line.length), 1);
  const width = Math.max(MIN_WIDTH, Math.round(longest * CHAR_WIDTH) + PADDING_X * 2);
  const height = lines.length * LINE_HEIGHT + PADDING_Y * 2;
  // A diamond is a square rotated 45 degrees, so its box has to be square too:
  // the rendered corners then touch the box edges exactly, and an edge routed to
  // the box lands on the shape instead of stopping short of it.
  if (node.shape === "diamond") {
    const side = Math.round(Math.max(width, height) * Math.SQRT2 * 0.78);
    return { width: side, height: side };
  }
  if (node.shape === "circle") {
    const side = Math.max(width, height);
    return { width: side, height: side };
  }
  return { width, height };
}

/**
 * Longest-path layering. Back edges are found first and left out of the ranking,
 * so a cycle produces a readable graph instead of an infinite descent.
 */
export function assignLayers(nodes: FlowNode[], edges: FlowEdge[]): Map<string, number> {
  const ids = new Set(nodes.map((node) => node.id));
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) continue;
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge.to]);
  }

  const back = new Set<FlowEdge>();
  const state = new Map<string, "open" | "done">();
  const walk = (id: string) => {
    state.set(id, "open");
    for (const next of outgoing.get(id) ?? []) {
      const seen = state.get(next);
      if (seen === "open") {
        for (const edge of edges) if (edge.from === id && edge.to === next) back.add(edge);
        continue;
      }
      if (seen === undefined) walk(next);
    }
    state.set(id, "done");
  };
  for (const node of nodes) if (!state.has(node.id)) walk(node.id);

  const forward = edges.filter((edge) => !back.has(edge) && ids.has(edge.from) && ids.has(edge.to));
  const layer = new Map<string, number>(nodes.map((node) => [node.id, 0]));

  // Relax until stable; the graph is a DAG now, so this settles in at most |V| rounds.
  for (let round = 0; round < nodes.length; round += 1) {
    let moved = false;
    for (const edge of forward) {
      const candidate = (layer.get(edge.from) ?? 0) + 1;
      if (candidate > (layer.get(edge.to) ?? 0)) {
        layer.set(edge.to, candidate);
        moved = true;
      }
    }
    if (!moved) break;
  }
  return layer;
}

/** One barycentre pass: each node drifts toward the average position of its parents. */
export function orderLayers(
  nodes: FlowNode[],
  edges: FlowEdge[],
  layers: Map<string, number>,
): string[][] {
  const depth = Math.max(...[...layers.values()], 0) + 1;
  const rows: string[][] = Array.from({ length: depth }, () => []);
  for (const node of nodes) rows[layers.get(node.id) ?? 0].push(node.id);

  for (let index = 1; index < rows.length; index += 1) {
    const previous = new Map(rows[index - 1].map((id, position) => [id, position]));
    const score = new Map<string, number>();
    for (const id of rows[index]) {
      const parents = edges
        .filter((edge) => edge.to === id && previous.has(edge.from))
        .map((edge) => previous.get(edge.from) as number);
      score.set(id, parents.length > 0 ? parents.reduce((a, b) => a + b, 0) / parents.length : Number.MAX_SAFE_INTEGER);
    }
    const original = new Map(rows[index].map((id, position) => [id, position]));
    rows[index] = [...rows[index]].sort(
      (left, right) =>
        (score.get(left) as number) - (score.get(right) as number) ||
        (original.get(left) as number) - (original.get(right) as number),
    );
  }
  return rows;
}

const horizontal = (direction: Direction) => direction === "LR" || direction === "RL";

export function layoutFlowchart(chart: Flowchart): FlowLayout {
  const layers = assignLayers(chart.nodes, chart.edges);
  const rows = orderLayers(chart.nodes, chart.edges, layers);
  const sizes = new Map(chart.nodes.map((node) => [node.id, measureNode(node)]));
  const byId = new Map(chart.nodes.map((node) => [node.id, node]));
  const across = horizontal(chart.direction);

  // "Depth" runs along the flow, "breadth" across it; transposing at the end is
  // what makes LR fall out of the same maths as TD.
  const depthOffsets: number[] = [];
  let depthCursor = 0;
  const rowBreadth = rows.map((row) => {
    const total = row.reduce((sum, id) => {
      const size = sizes.get(id) as { width: number; height: number };
      return sum + (across ? size.height : size.width);
    }, 0);
    return total + Math.max(0, row.length - 1) * NODE_GAP;
  });
  const widestRow = Math.max(...rowBreadth, 0);

  for (const row of rows) {
    depthOffsets.push(depthCursor);
    const deepest = Math.max(
      ...row.map((id) => {
        const size = sizes.get(id) as { width: number; height: number };
        return across ? size.width : size.height;
      }),
      0,
    );
    depthCursor += deepest + LAYER_GAP;
  }
  const totalDepth = Math.max(0, depthCursor - LAYER_GAP);

  const placed = new Map<string, LaidOutNode>();
  rows.forEach((row, rowIndex) => {
    let breadthCursor = (widestRow - rowBreadth[rowIndex]) / 2;
    for (const id of row) {
      const size = sizes.get(id) as { width: number; height: number };
      const node = byId.get(id) as FlowNode;
      const breadthSpan = across ? size.height : size.width;
      const depthStart = depthOffsets[rowIndex];

      placed.set(id, {
        ...node,
        layer: rowIndex,
        width: size.width,
        height: size.height,
        x: across ? depthStart : breadthCursor,
        y: across ? breadthCursor : depthStart,
      });
      breadthCursor += breadthSpan + NODE_GAP;
    }
  });

  const flip = chart.direction === "BT" || chart.direction === "RL";
  const nodes = [...placed.values()].map((node) =>
    flip
      ? across
        ? { ...node, x: totalDepth - node.x - node.width }
        : { ...node, y: totalDepth - node.y - node.height }
      : node,
  );
  const finals = new Map(nodes.map((node) => [node.id, node]));

  // An edge that skips a layer cannot be routed between its endpoints: the
  // straight path crosses whatever sits in the layers between them. Those edges
  // get a lane outside the node band instead, one per edge so they do not stack.
  const spans = (edge: FlowEdge): boolean => {
    const from = finals.get(edge.from);
    const to = finals.get(edge.to);
    return !!from && !!to && Math.abs(to.layer - from.layer) > 1;
  };
  const longEdges = chart.edges.filter(spans);
  const laneBand = longEdges.length * LANE_GAP + (longEdges.length > 0 ? LANE_GAP : 0);

  // Lanes sit past the widest row, across the flow: right of a vertical chart, below a horizontal one.
  const lanes = new Map(longEdges.map((edge, index) => [edge, widestRow + LANE_GAP * (index + 1)]));

  const edges = chart.edges.map((edge) =>
    route(edge, finals.get(edge.from), finals.get(edge.to), across, lanes.get(edge)),
  );

  return {
    direction: chart.direction,
    nodes,
    edges,
    width: across ? totalDepth : widestRow + laneBand,
    height: across ? widestRow + laneBand : totalDepth,
  };
}

/** Three orthogonal segments between neighbours; five through a lane when not. */
function route(
  edge: FlowEdge,
  from: LaidOutNode | undefined,
  to: LaidOutNode | undefined,
  across: boolean,
  lane?: number,
): LaidOutEdge {
  if (!from || !to) return { ...edge, segments: [], arrowAt: null, labelAt: null };
  if (lane !== undefined) return routeThroughLane(edge, from, to, across, lane);

  if (across) {
    const forward = to.x >= from.x;
    const startX = forward ? from.x + from.width : from.x;
    const endX = forward ? to.x : to.x + to.width;
    const startY = from.y + from.height / 2;
    const endY = to.y + to.height / 2;
    const midX = (startX + endX) / 2;

    return {
      ...edge,
      segments: [
        span(Math.min(startX, midX), startY, Math.abs(midX - startX), LINE),
        span(midX - LINE / 2, Math.min(startY, endY), LINE, Math.abs(endY - startY)),
        span(Math.min(midX, endX), endY, Math.abs(endX - midX), LINE),
      ],
      arrowAt: edge.arrow ? { x: endX, y: endY, direction: forward ? "right" : "left" } : null,
      labelAt: { x: midX, y: (startY + endY) / 2 },
    };
  }

  const forward = to.y >= from.y;
  const startY = forward ? from.y + from.height : from.y;
  const endY = forward ? to.y : to.y + to.height;
  const startX = from.x + from.width / 2;
  const endX = to.x + to.width / 2;
  const midY = (startY + endY) / 2;

  return {
    ...edge,
    segments: [
      span(startX - LINE / 2, Math.min(startY, midY), LINE, Math.abs(midY - startY)),
      span(Math.min(startX, endX), midY, Math.abs(endX - startX), LINE),
      span(endX - LINE / 2, Math.min(midY, endY), LINE, Math.abs(endY - midY)),
    ],
    arrowAt: edge.arrow ? { x: endX, y: endY, direction: forward ? "down" : "up" } : null,
    labelAt: { x: (startX + endX) / 2, y: midY },
  };
}

/**
 * Out of the source, down to a lane clear of every node, across, and back up
 * into the target. Longer than a direct route, and the only one that is honest
 * about not passing through the boxes in between.
 */
function routeThroughLane(
  edge: FlowEdge,
  from: LaidOutNode,
  to: LaidOutNode,
  across: boolean,
  lane: number,
): LaidOutEdge {
  // BT and RL charts flow the other way: leave from the source's far side and enter the target's near one.
  if (across) {
    const forward = to.x >= from.x;
    const step = forward ? LANE_GAP / 2 : -LANE_GAP / 2;
    const startX = forward ? from.x + from.width : from.x;
    const endX = forward ? to.x : to.x + to.width;
    const startY = from.y + from.height / 2;
    const endY = to.y + to.height / 2;
    const outX = startX + step;
    const inX = endX - step;

    return {
      ...edge,
      segments: [
        span(Math.min(startX, outX), startY, Math.abs(outX - startX), LINE),
        span(outX - LINE / 2, Math.min(startY, lane), LINE, Math.abs(lane - startY)),
        span(Math.min(outX, inX), lane, Math.abs(inX - outX), LINE),
        span(inX - LINE / 2, Math.min(endY, lane), LINE, Math.abs(lane - endY)),
        span(Math.min(inX, endX), endY, Math.abs(endX - inX), LINE),
      ],
      arrowAt: edge.arrow ? { x: endX, y: endY, direction: forward ? "right" : "left" } : null,
      labelAt: { x: (outX + inX) / 2, y: lane },
    };
  }

  const forward = to.y >= from.y;
  const step = forward ? LANE_GAP / 2 : -LANE_GAP / 2;
  const startY = forward ? from.y + from.height : from.y;
  const endY = forward ? to.y : to.y + to.height;
  const startX = from.x + from.width / 2;
  const endX = to.x + to.width / 2;
  const outY = startY + step;
  const inY = endY - step;

  return {
    ...edge,
    segments: [
      span(startX - LINE / 2, Math.min(startY, outY), LINE, Math.abs(outY - startY)),
      span(Math.min(startX, lane), outY, Math.abs(lane - startX), LINE),
      span(lane - LINE / 2, Math.min(outY, inY), LINE, Math.abs(inY - outY)),
      span(Math.min(lane, endX), inY, Math.abs(endX - lane), LINE),
      span(endX - LINE / 2, Math.min(inY, endY), LINE, Math.abs(endY - inY)),
    ],
    arrowAt: edge.arrow ? { x: endX, y: endY, direction: forward ? "down" : "up" } : null,
    labelAt: { x: lane, y: (outY + inY) / 2 },
  };
}

const span = (x: number, y: number, width: number, height: number): Segment => ({
  x,
  y,
  width: Math.max(width, LINE),
  height: Math.max(height, LINE),
});

/* -------------------------------------------------------------------------- */
/* Sequence diagrams                                                            */
/* -------------------------------------------------------------------------- */

function isWideCodePoint(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x11ff) ||
    (cp >= 0x3130 && cp <= 0x318f) ||
    (cp >= 0xac00 && cp <= 0xd7af) ||
    (cp >= 0x2e80 && cp <= 0x9fff) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    cp >= 0x1f000
  );
}

export function textWidth(text: string, fontSize: number): number {
  let wide = 0;
  let narrow = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (isWideCodePoint(cp)) wide += 1;
    else narrow += 1;
  }
  return (wide + narrow * 0.6) * fontSize;
}

export interface SequenceColumn {
  id: string;
  label: string;
  actor: boolean;
  centerX: number;
  width: number;
}

export interface SequenceLayout {
  rows: SequenceRow[];
  columns: SequenceColumn[];
  width: number;
  /** An estimate until the drawing is measured: rows grow with the lines their text wraps to. */
  height: number;
}

/** `frames` is how many blocks (loop, alt…) are open around the row, so their sides run past it. */
export type SequenceRow = { frames: number } & (
  | { kind: "note"; text: string; left: number; width: number }
  | {
      kind: "message";
      text: string;
      left: number;
      width: number;
      self: boolean;
      lineLeft: number;
      lineWidth: number;
      style: MessageStyle;
      arrow: ArrowHead;
      both: boolean;
      pointsRight: boolean;
      markerLeft: number;
    }
  | { kind: "block-start"; label: string; text: string }
  | { kind: "block-branch"; label: string; text: string }
  | { kind: "block-end" }
);

export const SEQUENCE_MARKER_SIZE = 10;
/** How far each nested block's frame sits inside the one around it. */
export const SEQUENCE_FRAME_INSET = 6;
const SEQ_FONT = 11;
const SEQ_ROW = 44;
const SEQ_HEADER = 40;
const SEQ_GAP = 40;
const SEQ_MIN_COLUMN = 96;
/** Text wider than this wraps rather than pushing the lifelines further apart. */
const SEQ_MAX_LABEL = 200;
const SEQ_LOOP = 24;
const SEQ_NOTE_GAP = 8;

const widestLine = (value: string, fontSize: number) =>
  Math.ceil(Math.max(...value.split("\n").map((line) => textWidth(line, fontSize))));

/**
 * Columns are sized to their own label, not to a shared width: one participant
 * called "Payment gateway" should not push every other column that wide. The
 * space between two neighbours grows to hold what is said between them.
 */
export function layoutSequence({ participants, events }: SequenceDiagram): SequenceLayout {
  const indexOf = new Map(participants.map((participant, index) => [participant.id, index]));
  const labelWidth = (value: string) => Math.min(SEQ_MAX_LABEL, widestLine(value, SEQ_FONT));
  const noteWidth = (value: string) => Math.max(64, labelWidth(value) + 14);

  // The least distance between lifeline i and the next one.
  const reach = participants.map(() => 0);
  const need = (index: number, distance: number) => {
    if (index >= 0 && index < reach.length - 1) reach[index] = Math.max(reach[index], distance);
  };
  for (const event of events) {
    if (event.kind === "message") {
      const from = indexOf.get(event.from)!;
      const to = indexOf.get(event.to)!;
      if (Math.abs(from - to) === 1) need(Math.min(from, to), labelWidth(event.text) + SEQUENCE_MARKER_SIZE * 2);
    } else if (event.kind === "note" && event.placement !== "over") {
      const beside = indexOf.get(event.over[0])!;
      need(event.placement === "right" ? beside : beside - 1, noteWidth(event.text) + SEQ_NOTE_GAP * 2);
    }
  }

  const columns: SequenceColumn[] = [];
  for (const participant of participants) {
    const width = Math.max(SEQ_MIN_COLUMN, widestLine(participant.label, NODE_FONT) + PADDING_X * 2);
    const previous = columns.at(-1);
    const centerX = previous
      ? previous.centerX + Math.max(previous.width / 2 + SEQ_GAP + width / 2, reach[columns.length - 1])
      : width / 2;
    columns.push({ ...participant, width, centerX });
  }

  const centers = new Map(columns.map((col) => [col.id, col.centerX]));
  const widths = new Map(columns.map((col) => [col.id, col.width]));
  let frames = 0;
  let deepest = 0;
  const rows: SequenceRow[] = [];
  for (const event of events) {
    if (event.kind === "block-start") {
      frames += 1;
      deepest = Math.max(deepest, frames);
      rows.push({ ...event, frames });
    } else if (event.kind === "block-branch") {
      rows.push({ ...event, frames });
    } else if (event.kind === "block-end") {
      rows.push({ kind: "block-end", frames });
      frames -= 1;
    } else if (event.kind === "note") {
      rows.push({ kind: "note", text: event.text, frames, ...placeNote(event, centers, noteWidth(event.text)) });
    } else {
      const from = centers.get(event.from)!;
      const to = centers.get(event.to)!;
      const self = event.from === event.to;
      const span = Math.abs(to - from);
      const width = self ? Math.max(widths.get(event.from)!, labelWidth(event.text) + 6) : span;
      const left = self ? from - width / 2 : Math.min(from, to);
      const pointsRight = to > from;
      let markerLeft = pointsRight ? span - SEQUENCE_MARKER_SIZE : 0;
      if (event.arrow === "cross") markerLeft = (pointsRight ? span : 0) - SEQUENCE_MARKER_SIZE / 2;
      rows.push({
        kind: "message",
        text: event.text,
        frames,
        left,
        width,
        self,
        lineLeft: self ? from - left : 0,
        lineWidth: self ? SEQ_LOOP : span,
        style: event.style,
        arrow: event.arrow,
        both: event.both === true,
        pointsRight,
        markerLeft,
      });
    }
  }

  // Notes and self-messages can reach past the outer columns, and frames run outside everything:
  // the canvas grows to hold them, and what is drawn shifts right by as much as grew on the left.
  const last = columns.at(-1);
  let start = 0;
  let end = last ? last.centerX + last.width / 2 : 0;
  for (const row of rows) {
    if (row.kind !== "note" && row.kind !== "message") continue;
    start = Math.min(start, row.left);
    end = Math.max(end, row.left + row.width);
  }
  const margin = deepest > 0 ? (deepest + 1) * SEQUENCE_FRAME_INSET : 0;
  const shift = margin - start;

  return {
    columns: columns.map((col) => ({ ...col, centerX: col.centerX + shift })),
    rows: rows.map((row) => (row.kind === "note" || row.kind === "message" ? { ...row, left: row.left + shift } : row)),
    width: end - start + margin * 2,
    height: SEQ_HEADER + events.length * SEQ_ROW + 12,
  };
}

function placeNote(
  note: { placement: NotePlacement; over: string[] },
  centers: ReadonlyMap<string, number>,
  width: number,
): { left: number; width: number } {
  const over = note.over.map((id) => centers.get(id)!);
  const first = Math.min(...over);
  const final = Math.max(...over);
  if (note.placement === "left") return { left: first - SEQ_NOTE_GAP - width, width };
  if (note.placement === "right") return { left: first + SEQ_NOTE_GAP, width };
  // Over several lifelines, the note covers all of them.
  const across = Math.max(width, first === final ? 0 : final - first + PADDING_X * 2);
  return { left: (first + final) / 2 - across / 2, width: across };
}

/* -------------------------------------------------------------------------- */
/* Fitting a drawing to the space it gets                                       */
/* -------------------------------------------------------------------------- */

/** Below this the labels stop being readable; scroll instead of shrinking further. */
export const MIN_SCALE = 0.55;
/** Above this a three-node diagram would look like a poster. */
export const MAX_SCALE = 1.3;

/**
 * How much to scale a drawing for the width it was actually given.
 *
 * A diagram has no business being rendered at whatever size its node labels
 * happened to add up to. Wide ones shrink to fit, small ones grow a little so
 * they do not sit lost in a wide row, and the shrinking stops where the text
 * stops being readable — past that the caller scrolls instead.
 */
export function fitScale(available: number, natural: number): number {
  if (!(available > 0) || !(natural > 0)) return 1;
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, available / natural));
}

/**
 * True when the drawing still does not fit after shrinking as far as it may,
 * or when the reader has zoomed a fitted drawing past the row.
 */
export function overflowsAfterFit(available: number, natural: number, zoom = 1): boolean {
  if (!(available > 0) || !(natural > 0)) return false;
  return natural * fitScale(available, natural) * zoom > available + 0.5;
}
