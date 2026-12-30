import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, Modal, ScrollView as SheetScrollView } from "@getpaseo/plugin/client/react-native";
import React, { useMemo, useState } from "react";
import { LayoutChangeEvent, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { parseFlowchart, type Flowchart, type NodeShape } from "../../shared/diagram/flowchart";
import {
  SEQUENCE_FRAME_INSET,
  SEQUENCE_MARKER_SIZE,
  layoutFlowchart,
  layoutSequence,
  type FlowLayout,
  type SequenceLayout,
  type SequenceRow,
  type LaidOutEdge,
  type LaidOutNode,
} from "../../shared/diagram/layout";
import { parseSequence, type ArrowHead, type MessageStyle } from "../../shared/diagram/sequence";
import { fitRowZoom, zoomIn, zoomOut } from "../../shared/diagram/zoom";
import { detailFor, parseDetails, type DiagramDetail } from "../../shared/logic/explain-logic";
import { isNode, text, type Props } from "../../shared/logic/values";
import { MarkdownText } from "../markdown";
import { RenderNode } from "../node-renderer";
import { useUiRuntime } from "../runtime";

const ARROW = 4;
const MIN_MEASURABLE = 120;

type ParsedDiagram =
  | { kind: "flow"; layout: FlowLayout; skipped: Flowchart["skipped"] }
  | { kind: "sequence"; layout: SequenceLayout }
  | { kind: "unsupported" };

type DrawableDiagram = Exclude<ParsedDiagram, { kind: "unsupported" }>;

function parseDiagram(source: string): ParsedDiagram {
  const flow = parseFlowchart(source);
  if (flow && flow.nodes.length > 0) {
    return { kind: "flow", layout: layoutFlowchart(flow), skipped: flow.skipped };
  }
  const sequence = parseSequence(source);
  if (sequence && sequence.participants.length > 0) {
    return { kind: "sequence", layout: layoutSequence(sequence) };
  }
  return { kind: "unsupported" };
}

export function Diagram({ props }: { props: Props }) {
  const { theme, compact } = useUiRuntime();
  const source = text(props.mermaid);
  const details = useMemo(() => parseDetails(props.details) ?? [], [props.details]);
  const parsed = useMemo(() => parseDiagram(source), [source]);
  const [selectedDetail, setSelectedDetail] = useState<DiagramDetail | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [popped, setPopped] = useState(false);
  const [available, setAvailable] = useState(0);
  const [sequenceHeight, setSequenceHeight] = useState<number>();
  const [zoom, setZoom] = useState(1);

  if (parsed.kind === "unsupported") {
    return (
      <View
        style={{
          borderRadius: 8,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface2,
          padding: 10,
        }}
      >
        <Text selectable style={{ color: theme.colors.foreground, fontFamily: "monospace", fontSize: 12 }}>
          {source}
        </Text>
      </View>
    );
  }

  const natural = parsed.layout;
  const baseScale = available > MIN_MEASURABLE ? Math.min(1.15, Math.max(0.55, available / natural.width)) : 1;
  const fitZoom = fitRowZoom(baseScale, natural.width, available);
  const scale = baseScale * zoom;
  const height = parsed.kind === "sequence" ? sequenceHeight ?? natural.height : natural.height;
  const box = {
    width: Math.ceil(natural.width * scale),
    height: Math.ceil(height * scale),
  };

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w >= MIN_MEASURABLE && w !== available) setAvailable(w);
  };

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 6 }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => setZoom(zoomOut)}
          style={{
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderRadius: 6,
            backgroundColor: theme.colors.surface2,
          }}
        >
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>−</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => setZoom(fitZoom)}
          style={{
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderRadius: 6,
            backgroundColor: theme.colors.surface2,
          }}
        >
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>
            {Math.round(zoom * 100)}%
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => setZoom(zoomIn)}
          style={{
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderRadius: 6,
            backgroundColor: theme.colors.surface2,
          }}
        >
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>+</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => setShowCode((s) => !s)}
          style={{
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderRadius: 6,
            backgroundColor: theme.colors.surface2,
          }}
        >
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>
            {showCode ? "Diagram" : "Mermaid"}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => setPopped(true)}
          style={{
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderRadius: 6,
            backgroundColor: theme.colors.surface2,
          }}
        >
          <Icon name="Maximize2" size={12} color={theme.colors.foregroundMuted} />
        </Pressable>
      </View>

      <View onLayout={onLayout} style={{ alignSelf: "stretch", height: 0 }} />

      {showCode ? (
        <View
          style={{
            borderRadius: 8,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface2,
            padding: 10,
          }}
        >
          <Text selectable style={{ color: theme.colors.foreground, fontFamily: "monospace", fontSize: 12 }}>
            {source}
          </Text>
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={!compact}>
          <View style={box}>
            <View
              onLayout={parsed.kind === "sequence" ? (event) => setSequenceHeight(event.nativeEvent.layout.height) : undefined}
              style={{
                width: natural.width,
                flexShrink: 0,
                transform: [{ scale }],
                transformOrigin: "top left",
              }}
            >
              <Drawing
                parsed={parsed}
                theme={theme}
                details={details}
                selectedKey={selectedDetail?.key ?? null}
                onSelectDetail={(detail) =>
                  setSelectedDetail((prev) => (prev?.key === detail.key ? null : detail))
                }
              />
            </View>
          </View>
        </ScrollView>
      )}

      {selectedDetail !== null ? (
        <DetailPanel detail={selectedDetail} theme={theme} compact={compact} onClose={() => setSelectedDetail(null)} />
      ) : null}

      {popped ? (
        <Modal
          title="Diagram"
          icon={<Icon name="Workflow" size={16} color={theme.colors.foregroundMuted} />}
          open={popped}
          onOpenChange={setPopped}
        >
          <Modal.Content>
            <SheetScrollView horizontal>
              <Drawing
                parsed={parsed}
                theme={theme}
                details={details}
                selectedKey={selectedDetail?.key ?? null}
                onSelectDetail={(detail) =>
                  setSelectedDetail((prev) => (prev?.key === detail.key ? null : detail))
                }
              />
            </SheetScrollView>
            {/* In full screen the inline panel is behind the sheet, so the detail opens here too. */}
            {selectedDetail !== null ? (
              <DetailPanel detail={selectedDetail} theme={theme} compact={compact} onClose={() => setSelectedDetail(null)} />
            ) : null}
          </Modal.Content>
        </Modal>
      ) : null}
    </View>
  );
}

function Drawing({
  parsed,
  theme,
  details,
  selectedKey,
  onSelectDetail,
}: {
  parsed: DrawableDiagram;
  theme: PluginTheme;
  details: readonly DiagramDetail[];
  selectedKey: string | null;
  onSelectDetail(detail: DiagramDetail): void;
}) {
  if (parsed.kind === "flow") {
    return (
      <View style={{ width: parsed.layout.width, height: parsed.layout.height, paddingBottom: 4 }}>
        {parsed.layout.edges.map((edge, index) => (
          <EdgeView key={index} edge={edge} theme={theme} />
        ))}
        {parsed.layout.nodes.map((node) => {
          const detail = detailFor(details, node.id, node.label);
          return (
            <NodeView
              key={node.id}
              node={node}
              theme={theme}
              hasDetail={detail !== null}
              selected={detail !== null && selectedKey === detail.key}
              onPress={() => {
                if (detail) onSelectDetail(detail);
              }}
            />
          );
        })}
      </View>
    );
  }
  return (
    <SequenceView
      layout={parsed.layout}
      theme={theme}
      details={details}
      selectedKey={selectedKey}
      onSelectDetail={onSelectDetail}
    />
  );
}

function DetailPanel({
  detail,
  theme,
  compact,
  onClose,
}: {
  detail: DiagramDetail;
  theme: PluginTheme;
  compact: boolean;
  onClose(): void;
}) {
  return (
    <View
      style={{
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        padding: 10,
        gap: 6,
      }}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text style={{ flexShrink: 1, color: theme.colors.accent, fontSize: 12, fontWeight: "600" }}>{detail.key}</Text>
        <Pressable onPress={onClose}>
          <Icon name="X" size={13} color={theme.colors.foregroundMuted} />
        </Pressable>
      </View>
      {detail.parts.map((part, idx) =>
        typeof part === "string" ? (
          <MarkdownText key={idx} text={part} theme={theme} compact={compact} />
        ) : isNode(part) ? (
          <RenderNode key={idx} node={part} />
        ) : null,
      )}
    </View>
  );
}

function radiusFor(shape: NodeShape, node: LaidOutNode): number {
  if (shape === "circle") return node.width / 2;
  if (shape === "stadium") return node.height / 2;
  if (shape === "round") return 12;
  return 6;
}

function NodeView({
  node,
  theme,
  hasDetail,
  selected,
  onPress,
}: {
  node: LaidOutNode;
  theme: PluginTheme;
  hasDetail: boolean;
  selected: boolean;
  onPress(): void;
}) {
  const borderColor = selected
    ? theme.colors.accent
    : hasDetail
      ? theme.colors.accent
      : theme.colors.border;

  // The node itself is what's pressed: a wrapper with no size of its own would make taps on a
  // lower node fall outside it on native.
  const style = {
    position: "absolute",
    left: node.x,
    top: node.y,
    width: node.width,
    height: node.height,
    borderRadius: radiusFor(node.shape, node),
    borderWidth: selected || hasDetail ? 1.5 : 1,
    borderColor,
    backgroundColor: theme.colors.surface2,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  } as const;
  const label = (
    <Text
      numberOfLines={2}
      style={{
        color: theme.colors.foreground,
        fontSize: 12,
        fontWeight: hasDetail ? "600" : "400",
        textAlign: "center",
      }}
    >
      {node.label}
    </Text>
  );
  return hasDetail ? (
    <Pressable accessibilityRole="button" onPress={onPress} style={style}>
      {label}
    </Pressable>
  ) : (
    <View style={style}>{label}</View>
  );
}

function EdgeView({ edge, theme }: { edge: LaidOutEdge; theme: PluginTheme }) {
  const color = theme.colors.foregroundMuted;
  return (
    <>
      {edge.segments.map((seg, i) => (
        <View
          key={i}
          style={{
            position: "absolute",
            left: seg.x,
            top: seg.y,
            width: seg.width,
            height: seg.height,
            backgroundColor: color,
          }}
        />
      ))}
      {edge.arrowAt ? (
        <View
          style={{
            position: "absolute",
            left: edge.arrowAt.x - ARROW,
            top: edge.arrowAt.y - ARROW,
            width: ARROW * 2,
            height: ARROW * 2,
            borderRadius: ARROW,
            backgroundColor: color,
          }}
        />
      ) : null}
      {edge.label && edge.labelAt ? (
        <View
          style={{
            position: "absolute",
            left: edge.labelAt.x - 40,
            top: edge.labelAt.y - 10,
            minWidth: 80,
            alignItems: "center",
          }}
        >
          <Text
            style={{
              color: theme.colors.foregroundMuted,
              backgroundColor: theme.colors.surface1,
              fontSize: 10.5,
              paddingHorizontal: 4,
            }}
          >
            {edge.label}
          </Text>
        </View>
      ) : null}
    </>
  );
}

function SequenceView({
  layout,
  theme,
  details,
  selectedKey,
  onSelectDetail,
}: {
  layout: SequenceLayout;
  theme: PluginTheme;
  details: readonly DiagramDetail[];
  selectedKey: string | null;
  onSelectDetail(detail: DiagramDetail): void;
}) {
  const { columns, width, rows } = layout;
  const { accent, border, surface2, foreground } = theme.colors;

  return (
    <View style={{ width, paddingBottom: 12 }}>
      <View style={{ flexDirection: "row", paddingVertical: 4 }}>
        {columns.map((col, index) => {
          const detail = detailFor(details, col.id, col.label);
          const previous = columns[index - 1];
          return (
            <Pressable
              key={col.id}
              // A participant with details opens them, as a flowchart's node does.
              disabled={detail === null}
              onPress={() => {
                if (detail) onSelectDetail(detail);
              }}
              style={{
                marginLeft: col.centerX - col.width / 2 - (previous ? previous.centerX + previous.width / 2 : 0),
                width: col.width,
                minHeight: 32,
                borderRadius: 6,
                borderWidth: detail === null ? 1 : detail.key === selectedKey ? 2 : 1.5,
                borderColor: detail === null ? border : accent,
                backgroundColor: surface2,
                justifyContent: "center",
                padding: 6,
              }}
            >
              <Text style={{ color: foreground, fontSize: 12, fontWeight: "600", textAlign: "center" }}>
                {col.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View>
        {columns.map((col) => (
          <View
            key={col.id}
            style={{
              position: "absolute",
              left: col.centerX - 0.75,
              top: 0,
              bottom: 0,
              width: 1.5,
              backgroundColor: border,
            }}
          />
        ))}
        {rows.map((row, index) => (
          <View key={index}>
            <SequenceFrames row={row} color={border} />
            <SequenceRowView row={row} canvas={width} theme={theme} />
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * The frames around a row. Heights are only known once text has wrapped, so a block's frame is not
 * one box: each row inside draws its stretch of the sides, and the first and last rows its ends.
 */
function SequenceFrames({ row, color }: { row: SequenceRow; color: string }) {
  return Array.from({ length: row.frames }, (_, depth) => {
    const innermost = depth === row.frames - 1;
    const opens = innermost && row.kind === "block-start";
    const closes = innermost && row.kind === "block-end";
    return (
      <View
        key={depth}
        style={{
          position: "absolute",
          left: depth * SEQUENCE_FRAME_INSET,
          right: depth * SEQUENCE_FRAME_INSET,
          top: opens ? 6 : 0,
          bottom: closes ? 6 : 0,
          borderColor: color,
          borderLeftWidth: 1,
          borderRightWidth: 1,
          borderTopWidth: opens ? 1 : 0,
          borderBottomWidth: closes ? 1 : 0,
        }}
      />
    );
  });
}

function SequenceRowView({ row, canvas, theme }: { row: SequenceRow; canvas: number; theme: PluginTheme }) {
  const { accent, border, surface1, surface2, foreground, foregroundMuted } = theme.colors;
  if (row.kind === "block-end") return <View style={{ height: 14 }} />;
  if (row.kind === "block-start" || row.kind === "block-branch") {
    const inset = (row.frames - 1) * SEQUENCE_FRAME_INSET;
    return (
      <View style={{ marginHorizontal: inset, paddingTop: 6 }}>
        {row.kind === "block-branch" ? <StyledLine length={canvas - inset * 2} style="dashed" color={border} thickness={1} /> : null}
        <Text
          style={{
            alignSelf: "flex-start",
            margin: 1,
            paddingHorizontal: 6,
            paddingVertical: 3,
            backgroundColor: surface2,
            color: foregroundMuted,
            fontSize: 10.5,
          }}
        >
          <Text style={{ color: foreground, fontWeight: "600" }}>{row.label}</Text>
          {row.text ? ` ${row.text}` : ""}
        </Text>
      </View>
    );
  }
  return (
    <View
      style={{ marginLeft: row.left, width: row.width, minHeight: 44, paddingVertical: 6, justifyContent: "center" }}
    >
      {row.kind === "note" ? (
        <View
          style={{
            padding: 4,
            borderRadius: 4,
            backgroundColor: surface2,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: border,
          }}
        >
          <Text style={{ color: foregroundMuted, fontSize: 11, lineHeight: 15, textAlign: "center" }}>{row.text}</Text>
        </View>
      ) : (
        <>
          {row.text ? (
            <Text
              style={{
                // Hides the lifelines the words would otherwise run across, but not the message's own two.
                alignSelf: "center",
                maxWidth: row.self ? row.width : row.width - 8,
                backgroundColor: surface1,
                paddingHorizontal: 3,
                color: foreground,
                fontSize: 11,
                lineHeight: 15,
                textAlign: "center",
                marginBottom: 4,
              }}
            >
              {row.text}
            </Text>
          ) : null}
          {/* The margin keeps 1.5pt lines starting on whole pixels, in centred rows too, so they all look alike. */}
          <View style={{ marginLeft: row.lineLeft, width: row.lineWidth, marginBottom: 1.5 }}>
            <StyledLine length={row.lineWidth} style={row.style} color={accent} />
            {row.self ? (
              <>
                <View style={{ alignSelf: "flex-end", height: 10.5 }}>
                  <StyledLine length={10.5} style={row.style} color={accent} vertical />
                </View>
                <StyledLine length={row.lineWidth} style={row.style} color={accent} />
              </>
            ) : null}
            {row.arrow !== "none" ? (
              <SequenceMarkerAt left={row.markerLeft} pointsRight={row.pointsRight} arrow={row.arrow} color={accent} />
            ) : null}
            {row.both && !row.self ? (
              <SequenceMarkerAt
                left={row.lineWidth - SEQUENCE_MARKER_SIZE - row.markerLeft}
                pointsRight={!row.pointsRight}
                arrow="filled"
                color={accent}
              />
            ) : null}
          </View>
        </>
      )}
    </View>
  );
}

const DASH = 5;
const DASH_GAP = 4;

/**
 * A solid or dashed line of a known length. Dashes are Views, not `borderStyle: "dashed"`:
 * iOS only draws that when all four sides match.
 */
function StyledLine({
  length,
  style,
  color,
  vertical = false,
  thickness = 1.5,
}: {
  length: number;
  style: MessageStyle;
  color: string;
  vertical?: boolean;
  thickness?: number;
}) {
  const size = (along: number) =>
    vertical ? { width: thickness, height: along } : { width: along, height: thickness };
  if (style === "solid") return <View style={{ ...size(length), backgroundColor: color }} />;
  const dashes = Math.ceil(length / (DASH + DASH_GAP));
  return (
    <View style={{ ...size(length), flexDirection: vertical ? "column" : "row", gap: DASH_GAP, overflow: "hidden" }}>
      {Array.from({ length: dashes }, (_, index) => (
        <View key={index} style={{ ...size(DASH), flexShrink: 0, backgroundColor: color }} />
      ))}
    </View>
  );
}

function SequenceMarkerAt({
  left,
  pointsRight,
  arrow,
  color,
}: {
  left: number;
  pointsRight: boolean;
  arrow: Exclude<ArrowHead, "none">;
  color: string;
}) {
  return (
    <View
      style={{
        position: "absolute",
        bottom: -4.25,
        left,
        width: SEQUENCE_MARKER_SIZE,
        height: 10,
        transform: [{ scaleX: pointsRight ? 1 : -1 }],
      }}
    >
      <SequenceMarker arrow={arrow} color={color} />
    </View>
  );
}

function SequenceMarker({ arrow, color }: { arrow: Exclude<ArrowHead, "none">; color: string }) {
  if (arrow === "filled") {
    return (
      <View
        style={{
          width: 0,
          height: 0,
          borderLeftWidth: SEQUENCE_MARKER_SIZE,
          borderTopWidth: 5,
          borderBottomWidth: 5,
          borderColor: "transparent",
          borderLeftColor: color,
        }}
      />
    );
  }
  if (arrow === "async") {
    return (
      <View
        style={{
          width: 8,
          height: 8,
          marginTop: 1,
          borderTopWidth: 2,
          borderRightWidth: 2,
          borderColor: color,
          transform: [{ rotate: "45deg" }],
        }}
      />
    );
  }
  return (
    <>
      {["45deg", "-45deg"].map((rotate) => (
        <View
          key={rotate}
          style={{
            position: "absolute",
            top: 4,
            width: SEQUENCE_MARKER_SIZE,
            height: 2,
            backgroundColor: color,
            transform: [{ rotate }],
          }}
        />
      ))}
    </>
  );
}
