import { Icon, TextInput, copyText as copyToClipboard, useToast } from "@getpaseo/plugin/client/react-native";
import { ExternalLink } from "@getpaseo/plugin/client/ui";
import { InlineMarkdown, MarkdownText } from "../markdown";
import { languageOf } from "../../shared/logic/highlight";
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { formatRatio, readBenchmark } from "../../shared/core/benchmark";
import {
  coverageTone,
  formatPercent as formatCovPercent,
  headline,
  percent as covPercent,
  mostUncovered,
  rangeLabel,
  readCoverage,
} from "../../shared/core/coverage";
import { groupOutdated, readDependencies } from "../../shared/core/dependencies";
import {
  findingLocation,
  fixAllRequest,
  fixThisMessage,
  fixView,
  isResolved,
  needsFix,
  readFindings,
  selectionMessage,
  severityLabel,
  severitySummary,
  sortFindings,
  statusCounts,
  statusSentence,
  verdictHeadline,
  type Finding,
  type FindingStatus,
  type SeverityScale,
} from "../../shared/core/findings";
import { readLogs, type LogLevel } from "../../shared/core/logs";
import { formatAmount, formatMs, formatPercent as formatPerfPercent } from "../../shared/core/perf-units";
import { formatElapsed, jobCountsText, readPipeline } from "../../shared/core/pipeline";
import { readTrace, sourcePath, type TraceRelation } from "../../shared/core/stack-trace";
import { countsText, failuresFirst, formatDuration, readTestRun } from "../../shared/core/test-results";
import { findNode, readTreemap, trail, visibleChildren } from "../../shared/core/treemap";
import { readWaterfall } from "../../shared/core/waterfall";
import {
  CHILD_PAGE,
  copyText as formatJsonCopy,
  defaultOpen,
  sizeText,
  visibleRows as visibleJsonRows,
} from "../../shared/logic/json-logic";
import { finiteNumber, optionalText, text, type Props, type Tone } from "../../shared/logic/values";
import { ErrorLine, MoreRow } from "../node-renderer";
import { propsKey, toneColor, usePersistedState, useUiRuntime } from "../runtime";
import { Code, Diff } from "./data";
import { useItemFeedback } from "./feedback";
import { CheckBox } from "./inputs";

const LOG_LINES_SHOWN = 150;

export function Logs({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const parsed = useMemo(() => readLogs(props.output), [props.output]);
  const command = optionalText(props.command);
  const exit = finiteNumber(props.exit);
  const [query, setQuery] = useState("");
  const [levelFilter, setLevelFilter] = useState<LogLevel | "all">("all");

  const [tail, setTail] = useState(LOG_LINES_SHOWN);
  const allLines = parsed.ok ? parsed.output.lines : null;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (allLines ?? []).filter((line) => {
      // "error" includes fatal lines: a filter for errors that hid the crash would mislead.
      if (levelFilter === "error" ? line.level !== "error" && line.level !== "fatal" : levelFilter !== "all" && line.level !== levelFilter)
        return false;
      if (q && !line.text.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allLines, levelFilter, query]);

  if (!parsed.ok) return <ErrorLine message={parsed.error} />;
  const { output } = parsed;
  // The end of a log is where it failed: keep the last lines, and say how many came before.
  const shown = filtered.slice(-tail);
  const earlier = filtered.length - shown.length;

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
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 10,
          paddingVertical: 7,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.colors.border,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {command ? (
            <Text style={{ color: theme.colors.foreground, fontFamily: "monospace", fontSize: 12 }}>
              $ {command}
            </Text>
          ) : (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
              {output.lines.length} lines
            </Text>
          )}
          {exit !== null ? (
            <Text
              style={{
                color: exit === 0 ? theme.colors.statusSuccess : theme.colors.statusDanger,
                fontSize: 11.5,
                fontWeight: "600",
              }}
            >
              exit {exit}
            </Text>
          ) : null}
        </View>
        <View style={{ flexDirection: "row", gap: 6 }}>
          {(["all", "error", "warn", "info"] as const).map((lvl) => (
            <Pressable
              key={lvl}
              onPress={() => setLevelFilter(lvl)}
              style={{
                paddingHorizontal: 6,
                paddingVertical: 2,
                borderRadius: 4,
                backgroundColor: levelFilter === lvl ? theme.colors.accent : theme.colors.surface1,
              }}
            >
              <Text
                style={{
                  color: levelFilter === lvl ? theme.colors.accentForeground : theme.colors.foregroundMuted,
                  fontSize: 11,
                }}
              >
                {lvl}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={{ paddingHorizontal: 10, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border }}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Filter logs…"
          placeholderTextColor={theme.colors.foregroundMuted}
          style={{
            color: theme.colors.foreground,
            fontSize: 12,
            paddingVertical: 2,
          }}
        />
      </View>
      {earlier > 0 ? (
        <MoreRow hidden={earlier} step={LOG_LINES_SHOWN} word="earlier" onPress={() => setTail((n) => n + LOG_LINES_SHOWN)} />
      ) : null}
      <ScrollView horizontal>
        <View style={{ padding: 10, gap: 2 }}>
          {shown.map((line) => {
            const color =
              line.level === "error" || line.level === "fatal"
                ? theme.colors.statusDanger
                : line.level === "warn"
                  ? theme.colors.statusWarning
                  : theme.colors.foreground;
            return (
              <View key={line.number} style={{ flexDirection: "row", gap: 8 }}>
                <Text
                  style={{
                    width: 34,
                    textAlign: "right",
                    color: theme.colors.foregroundMuted,
                    fontFamily: "monospace",
                    fontSize: 11,
                  }}
                >
                  {line.number}
                </Text>
                <Text selectable style={{ color, fontFamily: "monospace", fontSize: 11.5 }}>
                  {line.text}
                </Text>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const FRAMES_SHOWN = 12;

const RELATION_LABELS: Readonly<Record<TraceRelation, string>> = {
  cause: "Caused by",
  // The error above was raised while this one was being handled.
  context: "Raised while handling",
  member: "One of the errors",
  suppressed: "Suppressed",
};

export function StackTrace({ props }: { props: Props }) {
  const { theme, openFile } = useUiRuntime();
  const parsed = useMemo(() => readTrace(props.trace), [props.trace]);
  const title = optionalText(props.title);
  // Sections whose every frame is shown, past the first FRAMES_SHOWN.
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());
  if (!parsed.ok) return <ErrorLine message={parsed.error} />;
  const { trace } = parsed;

  return (
    <View
      style={{
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.statusDanger,
        backgroundColor: theme.colors.surface2,
        padding: 12,
        gap: 10,
      }}
    >
      {title ? (
        <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>{title}</Text>
      ) : null}
      {trace.sections.map((sec, sIdx) => {
        const all = expanded.has(sIdx);
        const hidden = all ? 0 : Math.max(0, sec.frames.length - FRAMES_SHOWN);
        return (
        <View key={sIdx} style={{ gap: 6, marginLeft: sec.depth * 12 }}>
          {/* How this error relates to the one above: what caused it, what it was handling. */}
          {sec.relation !== null ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5, fontWeight: "600" }}>
              {RELATION_LABELS[sec.relation]}
            </Text>
          ) : null}
          <Text selectable style={{ color: theme.colors.statusDanger, fontSize: 13, fontWeight: "700", fontFamily: "monospace" }}>
            {sec.type ? `${sec.type}: ${sec.message}` : sec.message}
          </Text>
          <View style={{ gap: 4 }}>
            {(all ? sec.frames : sec.frames.slice(0, FRAMES_SHOWN)).map((frame, fIdx) => {
              const path = sourcePath(frame);
              return (
                <Pressable
                  key={fIdx}
                  onPress={() => {
                    if (path && openFile) void openFile(path, frame.location?.line ?? undefined);
                  }}
                  style={{
                    paddingHorizontal: 8,
                    paddingVertical: 4,
                    borderRadius: 4,
                    backgroundColor: frame.app ? theme.colors.surface1 : "transparent",
                  }}
                >
                  <Text
                    selectable
                    style={{
                      color: frame.app ? theme.colors.foreground : theme.colors.foregroundMuted,
                      fontFamily: "monospace",
                      fontSize: 11.5,
                    }}
                  >
                    {frame.text}
                  </Text>
                </Pressable>
              );
            })}
            <MoreRow hidden={hidden} step={hidden} word="more frames" onPress={() => setExpanded((prev) => new Set(prev).add(sIdx))} />
            {sec.omitted > 0 ? (
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5, paddingHorizontal: 8 }}>
                … {sec.omitted} {sec.omitted === 1 ? "frame" : "frames"} the trace itself left out
              </Text>
            ) : null}
          </View>
        </View>
        );
      })}
      {trace.notes.map((note, idx) => (
        <Text key={idx} style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>
          {note}
        </Text>
      ))}
    </View>
  );
}

/** Findings shown before "Show N more": a loaded lint report can hold hundreds. */
const FINDINGS_SHOWN = 30;

type ItemFeedback = ReturnType<typeof useItemFeedback>;

function acceptIds(stored: unknown): string[] | null {
  return Array.isArray(stored) && stored.every((id) => typeof id === "string") ? stored : null;
}

export function Findings({ props }: { props: Props }) {
  const { theme, run, setQueued, queued, answer, superseded } = useUiRuntime();
  const parsed = useMemo(() => readFindings(props.items), [props.items]);
  const title = optionalText(props.title);
  const scope = `findings:${propsKey(props.items)}`;
  // Comments are on unless the spec turns them off: findings are what a reply argues about.
  const feedback = useItemFeedback(scope, {
    comments: props.comments !== false,
    editable: props.editable === true,
  });
  const [showAll, setShowAll] = useState(false);
  const [selected, setSelected] = usePersistedState<string[]>(`${scope}:selected`, [], acceptIds);
  const ordered = useMemo(() => (parsed.ok ? sortFindings(parsed.report.findings) : []), [parsed]);
  if (!parsed.ok) return <ErrorLine message={parsed.error} />;
  const { report } = parsed;
  const selectable = !answer && !superseded;
  const chosen = report.findings.filter((item) => item.id !== null && selected.includes(item.id));

  // The selection rides along with the reply as a list of ids, so the next message can refer to them.
  const select = (ids: string[]) => {
    setSelected(ids);
    const items = report.findings.filter((item) => item.id !== null && ids.includes(item.id));
    setQueued(`${scope}:selection`, selectionMessage(items, report.scale));
  };
  const toggle = (id: string) => select(selected.includes(id) ? selected.filter((each) => each !== id) : [...selected, id]);

  const openCount = report.findings.filter(needsFix).length;
  const fixAll = openCount > 1 ? fixAllRequest(report) : null;
  const verdict = verdictHeadline(report);
  const statuses = statusCounts(report.findings);
  const summary = [severitySummary(report.findings, report.scale), report.tool ?? ""].filter((part) => part !== "").join(" — ");
  const subject = report.review?.subject;
  const heading =
    title ?? (subject != null ? `${subject} review` : `${report.findings.length} finding${report.findings.length === 1 ? "" : "s"}`);
  const shown = showAll ? ordered : ordered.slice(0, FINDINGS_SHOWN);
  const hidden = ordered.length - shown.length;

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>{heading}</Text>
          {summary !== "" ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>{summary}</Text> : null}
        </View>
        {fixAll !== null ? (
          <Pressable
            onPress={() => void run([{ kind: "action", type: "send", text: fixAll }])}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 4,
              borderRadius: 6,
              backgroundColor: theme.colors.accent,
            }}
          >
            <Text style={{ color: theme.colors.accentForeground, fontSize: 11.5, fontWeight: "600" }}>
              Fix all {openCount}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {verdict !== null ? (
        <Text style={{ color: toneColor(theme, verdict.tone), fontSize: 12.5, fontWeight: "600" }}>{verdict.text}</Text>
      ) : null}
      {statuses.length > 0 ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          {openCount === 0 ? (
            <Text style={{ color: theme.colors.statusSuccess, fontSize: 12, fontWeight: "700" }}>All addressed</Text>
          ) : null}
          {statuses.map((entry) => (
            <View key={entry.status} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Icon name={STATUS_BADGES[entry.status].icon} size={11} color={toneColor(theme, STATUS_TONES[entry.status])} />
              <Text style={{ color: toneColor(theme, STATUS_TONES[entry.status]), fontSize: 11.5, fontWeight: "600" }}>{entry.text}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {chosen.length > 0 ? (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 8,
            backgroundColor: theme.colors.surface1,
          }}
        >
          <Text style={{ color: theme.colors.foreground, fontSize: 12, flex: 1 }}>
            {chosen.length} selected: {chosen.map((item) => item.id).join(", ")}
            {selectable && queued(`${scope}:selection`) !== null ? (
              <Text style={{ color: theme.colors.foregroundMuted }}> · added to your reply</Text>
            ) : null}
          </Text>
          {selectable ? (
            <>
              <Pressable
                onPress={() => void run([{ kind: "action", type: "send", text: `Fix ${chosen.length === 1 ? "this finding" : "these findings"}.` }])}
                style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, backgroundColor: theme.colors.accent }}
              >
                <Text style={{ color: theme.colors.accentForeground, fontSize: 11.5, fontWeight: "600" }}>
                  Fix selected
                </Text>
              </Pressable>
              <Pressable onPress={() => select([])} style={{ paddingHorizontal: 6, paddingVertical: 4 }}>
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>Clear</Text>
              </Pressable>
            </>
          ) : null}
        </View>
      ) : null}
      {shown.map((item) => {
        // Feedback is keyed by the finding's place in the report, so sorting doesn't move a comment.
        const index = report.findings.indexOf(item);
        const id = item.id;
        return (
          <FindingCard
            key={index}
            item={item}
            index={index}
            scale={report.scale}
            feedback={feedback}
            selected={id !== null && selected.includes(id)}
            onToggle={selectable && id !== null ? () => toggle(id) : null}
          />
        );
      })}
      {hidden > 0 ? (
        <Pressable onPress={() => setShowAll(true)} style={{ paddingVertical: 4 }}>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
            Show {hidden} more finding{hidden === 1 ? "" : "s"}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const STATUS_TONES: Readonly<Record<FindingStatus, Tone>> = {
  open: "neutral",
  deferred: "info",
  fixed: "good",
  verified: "good",
  rejected: "neutral",
  wontfix: "neutral",
};

/** How a status reads on its card: settled ones lead with it instead of the severity. */
const STATUS_BADGES: Readonly<Record<FindingStatus, { label: string; icon: string }>> = {
  open: { label: "Open", icon: "Circle" },
  deferred: { label: "Deferred", icon: "Forward" },
  fixed: { label: "Fixed", icon: "CircleCheck" },
  verified: { label: "Verified", icon: "CheckCheck" },
  rejected: { label: "Rejected", icon: "Ban" },
  wontfix: { label: "Won't fix", icon: "CircleMinus" },
};

function StatusBadge({ status }: { status: FindingStatus }) {
  const { theme } = useUiRuntime();
  const color = toneColor(theme, STATUS_TONES[status]);
  const badge = STATUS_BADGES[status];
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 999,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: color,
      }}
    >
      <Icon name={badge.icon} size={11} color={color} />
      <Text style={{ color, fontSize: 11, fontWeight: "700" }}>{badge.label}</Text>
    </View>
  );
}

/** On an open finding a reviewer checked and agrees is real: it still needs a fix. */
function AgreedBadge() {
  const { theme } = useUiRuntime();
  const color = toneColor(theme, "info");
  return (
    <View
      accessibilityLabel="Confirmed real by the reviewer"
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 999,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: color,
      }}
    >
      <Icon name="BadgeCheck" size={11} color={color} />
      <Text style={{ color, fontSize: 11, fontWeight: "700" }}>Confirmed real</Text>
    </View>
  );
}

function FindingCard({
  item,
  index,
  scale,
  feedback,
  selected,
  onToggle,
}: {
  item: Finding;
  index: number;
  scale: SeverityScale;
  feedback: ItemFeedback;
  selected: boolean;
  /** Null once the block is answered: the selection then only shows what was sent. */
  onToggle: (() => void) | null;
}) {
  const { theme, run, openFile } = useUiRuntime();
  const loc = findingLocation(item);
  const original = { title: item.title, detail: item.detail ?? "" };
  const shown = feedback.fields(index, original);
  const canOpen = item.file !== null && openFile !== null;
  const settled = !needsFix(item);
  const ruleUrl = item.url !== null && /^https?:\/\//i.test(item.url) ? item.url : null;
  const sevColor =
    item.severity === "critical" || item.severity === "high"
      ? theme.colors.statusDanger
      : item.severity === "medium"
        ? theme.colors.statusWarning
        : theme.colors.accent;
  const ruleText = item.rule !== null ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>{item.rule}</Text> : null;

  return (
    <View
      style={{
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: selected ? theme.colors.accent : theme.colors.border,
        backgroundColor: theme.colors.surface2,
        padding: 10,
        gap: 6,
        // Settled findings carry their status down the left edge; open ones stay plain.
        borderLeftWidth: settled ? 3 : StyleSheet.hairlineWidth,
        borderLeftColor: settled ? toneColor(theme, STATUS_TONES[item.status ?? "open"]) : selected ? theme.colors.accent : theme.colors.border,
        opacity: isResolved(item) && !selected ? 0.75 : 1,
      }}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: selected, disabled: onToggle === null }}
          accessibilityLabel={`Select ${item.id ?? item.title}`}
          disabled={onToggle === null}
          onPress={onToggle ?? undefined}
          hitSlop={8}
          style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}
        >
          <CheckBox checked={selected} />
          {item.id !== null ? (
            <Text
              selectable
              style={{
                color: theme.colors.foreground,
                fontFamily: "monospace",
                fontSize: 11.5,
                fontWeight: "700",
                paddingHorizontal: 5,
                paddingVertical: 1,
                borderRadius: 4,
                overflow: "hidden",
                backgroundColor: theme.colors.surface1,
              }}
            >
              {item.id}
            </Text>
          ) : null}
          <Text
            style={{
              color: settled ? theme.colors.foregroundMuted : theme.colors.foreground,
              fontSize: 13,
              fontWeight: "600",
              flex: 1,
            }}
          >
            {shown.title}
          </Text>
        </Pressable>
        {item.status !== null && item.status !== "open" ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {/* The severity it had, quietly: what matters now is that it's settled. */}
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 10.5, fontWeight: "600", textTransform: "uppercase" }}>
              {severityLabel(item.severity, scale)}
            </Text>
            <StatusBadge status={item.status} />
          </View>
        ) : (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {item.agreed ? <AgreedBadge /> : null}
            <Text style={{ color: sevColor, fontSize: 11, fontWeight: "700", textTransform: "uppercase" }}>
              {severityLabel(item.severity, scale)}
            </Text>
          </View>
        )}
      </View>
      {loc || ruleText ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8, rowGap: 2 }}>
          {loc ? (
            canOpen ? (
              <Pressable onPress={() => void openFile(item.file!, item.line ?? undefined)}>
                <Text style={{ color: theme.colors.accent, fontFamily: "monospace", fontSize: 11.5 }}>{loc}</Text>
              </Pressable>
            ) : (
              <Text selectable style={{ color: theme.colors.foregroundMuted, fontFamily: "monospace", fontSize: 11.5 }}>
                {loc}
              </Text>
            )
          ) : null}
          {ruleText !== null && ruleUrl !== null ? <ExternalLink href={ruleUrl}>{ruleText}</ExternalLink> : ruleText}
        </View>
      ) : null}
      {item.status !== null && statusSentence(item) !== STATUS_BADGES[item.status].label ? (
        <Text style={{ color: toneColor(theme, STATUS_TONES[item.status]), fontSize: 11.5, fontWeight: "600" }}>
          {statusSentence(item)}
        </Text>
      ) : null}
      {shown.detail ? (
        item.detailIsText ? (
          <Text selectable style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontFamily: "monospace" }}>
            {shown.detail}
          </Text>
        ) : (
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
            <InlineMarkdown text={shown.detail} theme={theme} />
          </Text>
        )
      ) : null}
      {item.evidence !== null ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
          <Text style={{ fontWeight: "600", color: theme.colors.foreground }}>Evidence: </Text>
          <InlineMarkdown text={item.evidence} theme={theme} />
        </Text>
      ) : null}
      {item.note !== null ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontStyle: "italic" }}>
          <InlineMarkdown text={item.note} theme={theme} />
        </Text>
      ) : null}
      <FindingFix item={item} />
      {feedback.controls(
        index,
        item.id === null ? `finding "${item.title}"` : `finding ${item.id} "${item.title}"`,
        original,
        needsFix(item) ? (
          <Pressable
            onPress={() => void run([{ kind: "action", type: "send", text: fixThisMessage(item) }])}
            style={{
              alignSelf: "flex-start",
              paddingHorizontal: 8,
              paddingVertical: 4,
              borderRadius: 6,
              backgroundColor: theme.colors.surface1,
            }}
          >
            <Text style={{ color: theme.colors.foreground, fontSize: 11.5, fontWeight: "500" }}>Fix this</Text>
          </Pressable>
        ) : undefined,
      )}
    </View>
  );
}

/** A reviewer's proposal shows as text; code, patches and tool edits fold away behind "Show fix". */
function FindingFix({ item }: { item: Finding }) {
  const { theme, readText } = useUiRuntime();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<string | null>(null);
  const fix = item.fix;
  const file = item.file;

  // Tool edits carry offsets, not text: read the file to show them as a patch.
  useEffect(() => {
    if (!open || fix?.kind !== "edits" || file === null || readText === null) return;
    let live = true;
    void readText(file).then((loaded) => {
      if (live && loaded.ok) setSource(loaded.text);
    });
    return () => {
      live = false;
    };
  }, [open, fix, file, readText]);

  if (fix === null) {
    return item.fixNote !== null ? (
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
        <Text style={{ fontWeight: "600", color: theme.colors.foreground }}>Fix: </Text>
        {item.fixNote}
      </Text>
    ) : null;
  }
  if (fix.kind === "proposal") {
    // One line reads inline after "Fix:"; steps, paragraphs or a code block get the full Markdown.
    if (!fix.text.includes("\n")) {
      return (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
          <Text style={{ fontWeight: "600", color: theme.colors.foreground }}>Fix: </Text>
          <InlineMarkdown text={fix.text} theme={theme} />
        </Text>
      );
    }
    return (
      <View style={{ gap: 4 }}>
        <Text style={{ fontWeight: "600", color: theme.colors.foreground, fontSize: 12 }}>Fix</Text>
        <MarkdownText text={fix.text} theme={theme} compact size={12} color={theme.colors.foregroundMuted} />
      </View>
    );
  }
  const view = fixView(fix, source, file);
  return (
    <View style={{ gap: 6 }}>
      <Pressable onPress={() => setOpen((value) => !value)} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Icon name={open ? "ChevronDown" : "ChevronRight"} size={12} color={theme.colors.foregroundMuted} />
        <Text style={{ color: theme.colors.foreground, fontSize: 12, fontWeight: "500" }}>
          {open ? "Hide fix" : "Show fix"}
        </Text>
        {item.fixNote !== null ? (
          <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 12, flexShrink: 1 }}>
            — {item.fixNote}
          </Text>
        ) : null}
      </Pressable>
      {open ? (
        view.kind === "patch" ? (
          <Diff props={{ patch: view.patch }} />
        ) : (
          <Code
            props={{
              code: view.kind === "code" ? view.code : view.text,
              // The fix's own language, else the file's.
              language: (view.kind === "code" ? view.language : null) ?? languageOf(file) ?? null,
            }}
          />
        )
      ) : null}
    </View>
  );
}

const COVERAGE_SHOWN = 25;

export function Coverage({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const parsed = useMemo(() => readCoverage(props.report), [props.report]);
  const [shown, setShown] = useState(COVERAGE_SHOWN);
  if (!parsed.ok) return <ErrorLine message={parsed.error} />;
  const { report } = parsed;
  // The files with the most uncovered lines first: the ones worth looking at.
  const files = mostUncovered(report.files, report.unit);
  const totalRatio = headline(report.total, report.unit);
  const totalPct = covPercent(totalRatio);

  return (
    <View style={{ gap: 8 }}>
      {totalPct !== null ? (
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>
            Total {report.unit} coverage
          </Text>
          <Text
            style={{
              color: toneColor(theme, coverageTone(totalPct)),
              fontSize: 15,
              fontWeight: "700",
            }}
          >
            {formatCovPercent(totalPct)} ({totalRatio?.covered}/{totalRatio?.total})
          </Text>
        </View>
      ) : null}
      <View
        style={{
          borderRadius: 8,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: theme.colors.border,
          overflow: "hidden",
        }}
      >
        {files.slice(0, shown).map((file, idx) => {
          const ratio = headline(file, report.unit);
          // A file with no lines (types only) has no percentage, not 0 %.
          const pct = covPercent(ratio);
          return (
            <View
              key={file.path}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 8,
                borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
                borderTopColor: theme.colors.border,
                gap: 3,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                <Text style={{ color: theme.colors.foreground, fontFamily: "monospace", fontSize: 12, flex: 1 }}>
                  {file.path}
                </Text>
                <Text
                  style={{
                    color: pct === null ? theme.colors.foregroundMuted : toneColor(theme, coverageTone(pct)),
                    fontSize: 12,
                    fontWeight: "600",
                  }}
                >
                  {pct === null ? "no lines" : formatCovPercent(pct)}
                </Text>
              </View>
              {file.uncovered && file.uncovered.length > 0 ? (
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11, fontFamily: "monospace" }}>
                  Uncovered lines: {file.uncovered.slice(0, 6).map(rangeLabel).join(", ")}
                </Text>
              ) : null}
            </View>
          );
        })}
        <MoreRow hidden={files.length - shown} step={COVERAGE_SHOWN} onPress={() => setShown((n) => n + COVERAGE_SHOWN)} />
      </View>
    </View>
  );
}

export function Dependencies({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const parsed = useMemo(() => readDependencies(props.report), [props.report]);
  if (!parsed.ok) return <ErrorLine message={parsed.error} />;
  const { report } = parsed;
  const groups = groupOutdated(report.outdated);
  // A clean report is news too: say what was checked and that nothing needs doing.
  const allClear = [
    report.auditSource !== null && report.vulnerable.length === 0 ? "No known vulnerabilities" : null,
    report.source !== null && report.outdated.length === 0 ? "Everything is up to date" : null,
  ].filter((line): line is string => line !== null);

  return (
    <View style={{ gap: 10 }}>
      {allClear.map((line) => (
        <View key={line} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Icon name="CircleCheck" size={14} color={theme.colors.statusSuccess} />
          <Text style={{ color: theme.colors.foreground, fontSize: 12.5 }}>{line}</Text>
        </View>
      ))}
      {report.vulnerable.length > 0 ? (
        <View style={{ gap: 6 }}>
          <Text style={{ color: theme.colors.statusDanger, fontSize: 12.5, fontWeight: "600" }}>
            Vulnerabilities ({report.vulnerable.length})
          </Text>
          {report.vulnerable.map((v, idx) => (
            <View
              key={idx}
              style={{
                padding: 8,
                borderRadius: 6,
                backgroundColor: theme.colors.surface2,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: theme.colors.statusDanger,
                gap: 2,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontFamily: "monospace", fontSize: 12, fontWeight: "600" }}>
                  {v.name}
                </Text>
                <Text style={{ color: theme.colors.statusDanger, fontSize: 11, fontWeight: "700" }}>
                  {v.severity}
                </Text>
              </View>
              {v.advisories[0]?.title ? (
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>
                  {v.advisories[0].title}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      {groups.map((group) => (
        <View key={group.key} style={{ gap: 4 }}>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5, fontWeight: "600", textTransform: "uppercase" }}>
            {group.key} updates ({group.packages.length})
          </Text>
          <View
            style={{
              borderRadius: 8,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: theme.colors.border,
              overflow: "hidden",
            }}
          >
            {group.packages.map((pkg, idx) => (
              <View
                key={pkg.name}
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
                  borderTopColor: theme.colors.border,
                }}
              >
                <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontFamily: "monospace", fontSize: 12 }}>
                  {pkg.name}
                </Text>
                <Text style={{ color: theme.colors.foregroundMuted, fontFamily: "monospace", fontSize: 12 }}>
                  {pkg.current ?? "not installed"} → <Text style={{ color: theme.colors.accent }}>{pkg.latest}</Text>
                </Text>
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

export function Pipeline({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const parsed = useMemo(() => readPipeline(props.run), [props.run]);
  if (!parsed.ok) return <ErrorLine message={parsed.error} />;
  const { run } = parsed;

  return (
    <View
      style={{
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        padding: 10,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>
          {run.title ?? run.name ?? "Pipeline"}
        </Text>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>
          {jobCountsText(run.counts)}
        </Text>
      </View>
      {run.stages.map((stage, sIdx) => (
        <View key={sIdx} style={{ gap: 4 }}>
          {stage.name ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5, fontWeight: "600" }}>
              {stage.name}
            </Text>
          ) : null}
          {stage.jobs.map((job, jIdx) => {
            const color =
              job.status === "success"
                ? theme.colors.statusSuccess
                : job.status === "failure"
                  ? theme.colors.statusDanger
                  : job.status === "in_progress"
                    ? theme.colors.accent
                    : theme.colors.foregroundMuted;
            return (
              <View
                key={jIdx}
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                  paddingHorizontal: 8,
                  paddingVertical: 6,
                  borderRadius: 6,
                  backgroundColor: theme.colors.surface1,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                  <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
                  {job.url ? (
                    <ExternalLink href={job.url}>
                      <Text style={{ color: theme.colors.foreground, fontSize: 12.5 }}>{job.name}</Text>
                    </ExternalLink>
                  ) : (
                    <Text style={{ color: theme.colors.foreground, fontSize: 12.5 }}>{job.name}</Text>
                  )}
                </View>
                {job.ms !== null ? (
                  <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>
                    {formatElapsed(job.ms)}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

export function Benchmark({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const unit = optionalText(props.unit);
  const parsed = useMemo(() => readBenchmark(props.results, unit), [props.results, unit]);
  if (!parsed.ok) return <ErrorLine message={parsed.error} />;
  const { report } = parsed;

  if (report.kind === "compare") {
    return (
      <View
        style={{
          borderRadius: 8,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: theme.colors.border,
          overflow: "hidden",
        }}
      >
        {report.rows.map((row, idx) => {
          // A row whose conditions differ isn't judged better or worse.
          const color = !row.comparable
            ? theme.colors.foregroundMuted
            : row.verdict === "better"
              ? theme.colors.statusSuccess
              : row.verdict === "worse"
                ? theme.colors.statusDanger
                : theme.colors.foregroundMuted;
          return (
            <View
              key={idx}
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
                paddingHorizontal: 10,
                paddingVertical: 8,
                borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
                borderTopColor: theme.colors.border,
              }}
            >
              <Text style={{ color: theme.colors.foreground, fontSize: 12.5, flex: 1 }}>{row.name}</Text>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontFamily: "monospace" }}>
                {formatAmount(row.before, row.unit)} → {formatAmount(row.after, row.unit)}{" "}
                {row.percent !== null ? (
                  <Text style={{ color, fontWeight: "600" }}>({formatPerfPercent(row.percent)})</Text>
                ) : null}
              </Text>
            </View>
          );
        })}
      </View>
    );
  }

  if (report.kind === "runs") {
    return (
      <View style={{ gap: 8 }}>
        {report.groups.map((group, gIdx) => (
          <View
            key={gIdx}
            style={{
              borderRadius: 8,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: theme.colors.border,
              overflow: "hidden",
            }}
          >
            {group.runs.map((run, rIdx) => (
              <View
                key={rIdx}
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  borderTopWidth: rIdx === 0 ? 0 : StyleSheet.hairlineWidth,
                  borderTopColor: theme.colors.border,
                }}
              >
                <Text style={{ color: theme.colors.foreground, fontSize: 12.5, flex: 1 }}>{run.name}</Text>
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontFamily: "monospace" }}>
                  {formatAmount(run.mean, report.unit)}{" "}
                  {run.failed
                    ? "(failed)"
                    : run.ratio > 1
                      ? `(${formatRatio(run.ratio, run.ratioStddev)}×)`
                      : "(fastest)"}
                </Text>
              </View>
            ))}
          </View>
        ))}
      </View>
    );
  }

  return (
    <View
      style={{
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.border,
        overflow: "hidden",
      }}
    >
      {report.runs.map((run, idx) => (
        <View
          key={idx}
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            paddingHorizontal: 10,
            paddingVertical: 8,
            borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
            borderTopColor: theme.colors.border,
          }}
        >
          <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 12.5 }}>{run.name}</Text>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontFamily: "monospace" }}>
            {Object.entries(run.values)
              .map(([k, v]) => `${k}: ${v}`)
              .join(" · ")}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function Waterfall({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const unit = optionalText(props.unit);
  const parsed = useMemo(() => readWaterfall(props.spans, unit), [props.spans, unit]);
  if (!parsed.ok) return <ErrorLine message={parsed.error} />;
  const { waterfall } = parsed;
  const total = Math.max(1, waterfall.total);

  return (
    <View style={{ gap: 6 }}>
      {waterfall.spans.slice(0, 40).map((span) => {
        const leftPct = Math.min(95, Math.max(0, (span.start / total) * 100));
        const widthPct = Math.min(100 - leftPct, Math.max(2, ((span.end - span.start) / total) * 100));
        return (
          <View key={span.index} style={{ gap: 2 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.foreground,
                  fontSize: 12,
                  paddingLeft: span.depth * 10,
                  flex: 1,
                }}
              >
                {span.name}
              </Text>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5, fontFamily: "monospace" }}>
                {formatMs(span.end - span.start)}
              </Text>
            </View>
            <View style={{ height: 7, borderRadius: 3.5, backgroundColor: theme.colors.surface2 }}>
              <View
                style={{
                  marginLeft: `${leftPct}%`,
                  width: `${widthPct}%`,
                  height: "100%",
                  borderRadius: 3.5,
                  backgroundColor: theme.colors.accent,
                }}
              />
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function Treemap({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const unit = optionalText(props.unit);
  const parsed = useMemo(() => readTreemap(props.items, unit), [props.items, unit]);
  const [focusPath, setFocusPath] = useState("");
  if (!parsed.ok) return <ErrorLine message={parsed.error} />;
  const { treemap } = parsed;
  const current = findNode(treemap.root, focusPath) ?? treemap.root;
  const crumbs = trail(treemap.root, current.path);
  const { nodes } = visibleChildren(current, 16);
  const total = Math.max(1, current.value);

  return (
    <View style={{ gap: 8 }}>
      {crumbs.length > 1 ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
          {crumbs.map((c, idx) => (
            <Pressable key={c.path} onPress={() => setFocusPath(c.path)}>
              <Text style={{ color: theme.colors.accent, fontSize: 12 }}>
                {c.name || "root"}
                {idx < crumbs.length - 1 ? " / " : ""}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={{ gap: 6 }}>
        {nodes.map((node) => {
          const pct = Math.round((node.value / total) * 100);
          return (
            <Pressable
              key={node.path}
              onPress={() => {
                if (node.children.length > 0) setFocusPath(node.path);
              }}
              style={{
                padding: 8,
                borderRadius: 6,
                backgroundColor: theme.colors.surface2,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: theme.colors.border,
                gap: 4,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontFamily: "monospace", fontSize: 12 }}>
                  {node.name}
                </Text>
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                  {formatAmount(node.value, treemap.unit)} ({pct}%)
                </Text>
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: theme.colors.surface1 }}>
                <View
                  style={{
                    width: `${Math.max(2, pct)}%`,
                    height: "100%",
                    borderRadius: 3,
                    backgroundColor: theme.colors.accent,
                  }}
                />
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const TESTS_SHOWN = 30;

export function Tests({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const parsed = useMemo(() => readTestRun(props.results), [props.results]);
  const title = optionalText(props.title);
  const [shown, setShown] = useState(TESTS_SHOWN);
  if (!parsed.ok) return <ErrorLine message={parsed.error} />;
  const { run } = parsed;
  // Failures first, so the one that matters is never behind the first screenful of passes.
  const ordered = failuresFirst(run.tests);

  return (
    <View
      style={{
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        padding: 10,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>
          {title ?? "Test results"}
        </Text>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
          {countsText(run.counts)}
          {run.ms !== null ? ` · ${formatDuration(run.ms)}` : ""}
        </Text>
      </View>
      <View style={{ gap: 4 }}>
        {ordered.slice(0, shown).map((tc, idx) => {
          const color =
            tc.status === "passed"
              ? theme.colors.statusSuccess
              : tc.status === "failed"
                ? theme.colors.statusDanger
                : theme.colors.foregroundMuted;
          return (
            <View
              key={idx}
              style={{
                padding: 8,
                borderRadius: 6,
                backgroundColor: theme.colors.surface1,
                gap: 4,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                <View style={{ flexDirection: "row", gap: 6, flex: 1 }}>
                  <View style={{ paddingTop: 1 }}>
                    <Icon name={tc.status === "passed" ? "CircleCheck" : tc.status === "failed" ? "CircleX" : "Circle"} size={13} color={color} />
                  </View>
                  <Text style={{ color: theme.colors.foreground, fontSize: 12.5, flex: 1 }}>{tc.name}</Text>
                </View>
                {tc.ms !== null ? (
                  <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>
                    {formatDuration(tc.ms)}
                  </Text>
                ) : null}
              </View>
              {tc.message ? (
                <Text
                  selectable
                  style={{ color: theme.colors.statusDanger, fontFamily: "monospace", fontSize: 11.5 }}
                >
                  {tc.message}
                </Text>
              ) : null}
            </View>
          );
        })}
        <MoreRow hidden={ordered.length - shown} step={TESTS_SHOWN} onPress={() => setShown((n) => n + TESTS_SHOWN)} />
      </View>
    </View>
  );
}

const JSON_ROWS_SHOWN = 80;

export function Json({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const toast = useToast();
  const root = props.value ?? null;
  const label = optionalText(props.label);
  const initial = useMemo(() => [...defaultOpen(root)], [root]);
  const [openIds, setOpenIds] = usePersistedState<string[]>(
    `json:${propsKey(root)}`,
    initial,
    (v) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : null),
  );
  const openSet = useMemo(() => new Set(["$", ...openIds]), [openIds]);
  // How many children each node shows; its "… N more" row pages in the next CHILD_PAGE.
  const [pages, setPages] = useState<Readonly<Record<string, number>>>({});
  const [rowLimit, setRowLimit] = useState(JSON_ROWS_SHOWN);
  const rows = useMemo(
    () => visibleJsonRows(root, (id) => openSet.has(id), (id) => pages[id] ?? CHILD_PAGE),
    [root, openSet, pages],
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
        <Text style={{ flexShrink: 1, color: theme.colors.foregroundMuted, fontSize: 11.5 }}>
          {label ?? "JSON"} · {sizeText(root)}
        </Text>
        <Pressable
          onPress={() => {
            void copyToClipboard(formatJsonCopy(root)).then(
              () => toast.show("Copied JSON", { variant: "success" }),
              () => toast.error("Could not copy"),
            );
          }}
        >
          <Icon name="Copy" size={13} color={theme.colors.foregroundMuted} />
        </Pressable>
      </View>
      <View style={{ paddingVertical: 6 }}>
        {rows.slice(0, rowLimit).map((row) => {
          if (row.type === "more") {
            const parent = row.parent;
            return (
              <Pressable
                key={row.id}
                accessibilityRole="button"
                onPress={() => setPages((p) => ({ ...p, [parent]: row.shown + CHILD_PAGE }))}
              >
                <Text style={{ paddingLeft: 10 + row.depth * 14, color: theme.colors.accent, fontSize: 11.5 }}>
                  … {row.remaining} more
                </Text>
              </Pressable>
            );
          }
          const expandable = row.children > 0;
          const isOpen = openSet.has(row.id);
          return (
            <Pressable
              key={row.id}
              onPress={() => {
                if (!expandable) return;
                setOpenIds((prev) =>
                  prev.includes(row.id) ? prev.filter((x) => x !== row.id) : [...prev, row.id],
                );
              }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                paddingLeft: 10 + row.depth * 14,
                paddingRight: 10,
                paddingVertical: 3,
                gap: 6,
              }}
            >
              {expandable ? (
                <Icon
                  name={isOpen ? "ChevronDown" : "ChevronRight"}
                  size={12}
                  color={theme.colors.foregroundMuted}
                />
              ) : (
                <View style={{ width: 12 }} />
              )}
              {row.key !== null ? (
                <Text style={{ color: theme.colors.accent, fontFamily: "monospace", fontSize: 12 }}>
                  {String(row.key)}:
                </Text>
              ) : null}
              <Text
                selectable
                numberOfLines={1}
                style={{ color: theme.colors.foreground, fontFamily: "monospace", fontSize: 12, flex: 1 }}
              >
                {expandable ? sizeText(row.value) : JSON.stringify(row.value)}
              </Text>
            </Pressable>
          );
        })}
        <MoreRow hidden={rows.length - rowLimit} step={JSON_ROWS_SHOWN} onPress={() => setRowLimit((n) => n + JSON_ROWS_SHOWN)} />
      </View>
    </View>
  );
}
