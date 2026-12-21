import { openExternalUrl } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/react-native";
import { ExternalLink } from "@getpaseo/plugin/client/ui";
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { acceptanceVerdict, checkLabel, readAcceptance, verdictLine, type Evidence } from "../../shared/core/acceptance";
import { readCompare } from "../../shared/core/compare";
import {
  ATTENTION_LABEL,
  CHECKS_LABEL,
  changeTotals,
  checkCounts,
  MERGEABILITY_LABEL,
  PR_STATE_LABEL,
  relativeTime,
  REVIEW_LABEL,
  parseChangesTarget,
  parseCommitLimit,
  parsePullRequestRef,
  parseRev,
  parsePathFilter,
  parseThreadIds,
  scopeLabel,
  threadStatusLabel,
  type ChangesResult,
  type CommitInfo,
  type CommitsResult,
  type EnvironmentsResult,
  type PullRequestResult,
  type ThreadsResult,
} from "../../shared/core/project";
import { chainSummary, readProvenance } from "../../shared/core/provenance";
import { previewText } from "../../shared/core/thread-activity";
import { threadSummary } from "../../shared/core/environments";
import { analyse, countsText as werCountsText, formatWer, readTracks } from "../../shared/core/transcript";
import { optionalText, type Props, type Tone } from "../../shared/logic/values";
import { useProjectRpc } from "../loaders";
import { ErrorLine } from "../node-renderer";
import { toneColor, toneMutedColor, useUiRuntime } from "../runtime";
import { LoadedImageView } from "./content";
import { Diff } from "./data";
import { GraphCanvas, graphWidth, type GraphCommit, type GraphMetrics } from "./graph-canvas";
import { layoutGraph } from "../../shared/core/jj-graph";

const CHANGES_ROWS = 50;

export function Changes({ props }: { props: Props }) {
  const { theme, agentId, blockKey } = useUiRuntime();
  const projectRpc = useProjectRpc();
  const rawTarget = optionalText(props.target);
  const parsedPaths = parsePathFilter(props.paths);
  const [state, setState] = useState<ChangesResult | null>(null);
  const [expandedFile, setExpandedFile] = useState<string | null>(null);
  // Keyed by the request so a new target or path filter starts collapsed again.
  const requestKey = `${rawTarget ?? ""}|${JSON.stringify(parsedPaths.ok ? parsedPaths.value : null)}`;
  const [expandedFor, setExpandedFor] = useState<string | null>(null);
  const showAll = expandedFor === requestKey;

  useEffect(() => {
    const parsedTarget = parseChangesTarget(rawTarget);
    if (!parsedTarget.ok || !parsedPaths.ok) return;
    let live = true;
    void projectRpc
      .changes({
        agentId: agentId ?? "gallery",
        target: rawTarget,
        paths: parsedPaths.value ? [...parsedPaths.value] : null,
        blockKey,
        refresh: false,
      })
      .then((res) => {
        if (live) setState(res);
      });
    return () => {
      live = false;
    };
  }, [agentId, blockKey, parsedPaths, projectRpc, rawTarget]);

  if (!parsedPaths.ok) return <ErrorLine message={parsedPaths.error} />;
  if (state === null) {
    return (
      <View style={{ padding: 10, borderRadius: 8, backgroundColor: theme.colors.surface2 }}>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>Reading changes…</Text>
      </View>
    );
  }
  if (!state.ok) return <ErrorLine message={state.message} />;

  const totals = changeTotals(state.files);
  const patchByPath = new Map(state.patches.map((p) => [p.path, p.patch]));
  const shownFiles = showAll ? state.files : state.files.slice(0, CHANGES_ROWS);
  const hiddenFiles = state.files.length - shownFiles.length;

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
          paddingHorizontal: 10,
          paddingVertical: 8,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.colors.border,
        }}
      >
        <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 12.5, fontWeight: "600" }}>
          {scopeLabel(state.scope)}
        </Text>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontFamily: "monospace" }}>
          {totals.files} files ·{" "}
          <Text style={{ color: theme.colors.statusSuccess }}>+{totals.additions}</Text>{" "}
          <Text style={{ color: theme.colors.statusDanger }}>−{totals.deletions}</Text>
        </Text>
      </View>
      {shownFiles.map((file, idx) => {
        const patch = patchByPath.get(file.path);
        const isOpen = expandedFile === file.path;
        return (
          <View
            key={file.path}
            style={{
              borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
              borderTopColor: theme.colors.border,
            }}
          >
            <Pressable
              onPress={() => setExpandedFile(isOpen ? null : file.path)}
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                paddingHorizontal: 10,
                paddingVertical: 7,
              }}
            >
              <Text style={{ color: theme.colors.foreground, fontFamily: "monospace", fontSize: 12, flex: 1 }}>
                {file.path}
                {file.untracked ? <Text style={{ color: theme.colors.foregroundMuted, fontFamily: undefined }}> · untracked</Text> : null}
                {file.diff === "binary" || file.diff === "too-large" ? (
                  <Text style={{ color: theme.colors.foregroundMuted, fontFamily: undefined }}>
                    {file.diff === "binary" ? " · binary" : " · too large to show"}
                  </Text>
                ) : null}
              </Text>
              <Text style={{ color: theme.colors.foregroundMuted, fontFamily: "monospace", fontSize: 12 }}>
                <Text style={{ color: theme.colors.statusSuccess }}>+{file.additions}</Text>{" "}
                <Text style={{ color: theme.colors.statusDanger }}>−{file.deletions}</Text>
              </Text>
            </Pressable>
            {isOpen && patch ? (
              <View style={{ paddingHorizontal: 10, paddingBottom: 8 }}>
                <Diff props={{ patch }} />
              </View>
            ) : null}
          </View>
        );
      })}
      {state.listTruncated ? (
        <Text
          style={{
            color: theme.colors.foregroundMuted,
            fontSize: 12,
            paddingHorizontal: 10,
            paddingVertical: 8,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: theme.colors.border,
          }}
        >
          Too many untracked files to list them all
        </Text>
      ) : null}
      {hiddenFiles > 0 ? (
        <Pressable
          onPress={() => setExpandedFor(requestKey)}
          style={{
            paddingHorizontal: 10,
            paddingVertical: 8,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: theme.colors.border,
          }}
        >
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
            Show {hiddenFiles} more file{hiddenFiles === 1 ? "" : "s"}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Commits({ props }: { props: Props }) {
  const { theme, agentId, blockKey } = useUiRuntime();
  const projectRpc = useProjectRpc();
  const limitParsed = parseCommitLimit(props.limit);
  const revsParsed = parseRev(props.revs, "Commits revs");
  const revs = revsParsed.ok ? revsParsed.value : null;
  const graph = props.graph === true;
  const [state, setState] = useState<CommitsResult | null>(null);
  const [openSha, setOpenSha] = useState<string | null>(null);

  useEffect(() => {
    if (!limitParsed.ok || !revsParsed.ok) return;
    let live = true;
    void projectRpc
      .commits({ agentId: agentId ?? "gallery", blockKey, refresh: false, revs, graph })
      .then((res) => {
        if (live) setState(res);
      });
    return () => {
      live = false;
    };
  }, [agentId, blockKey, limitParsed.ok, revsParsed.ok, revs, graph, projectRpc]);

  if (!limitParsed.ok) return <ErrorLine message={limitParsed.error} />;
  if (!revsParsed.ok) return <ErrorLine message={revsParsed.error} />;
  if (state === null) {
    return (
      <View style={{ padding: 10, borderRadius: 8, backgroundColor: theme.colors.surface2 }}>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>Reading commits…</Text>
      </View>
    );
  }
  if (!state.ok) return <ErrorLine message={state.message} />;

  const jj = state.vcs === "jj";
  const shown = limitParsed.value ? state.commits.slice(0, limitParsed.value) : state.commits;
  const where = state.branch ?? (state.head === null ? "HEAD" : jj ? `@ ${state.head}` : `detached ${state.head}`);
  const heading =
    state.revs != null ? `${jj ? "revset" : "range"} ${state.revs}` : state.onBase ? `Latest on ${state.branch ?? state.base}` : `${where} vs ${state.base}`;
  const position = state.onBase || state.ahead === null ? null : `${state.ahead} ahead · ${state.behind ?? 0} behind`;
  const total = state.commits.length;
  const count =
    shown.length < total
      ? `${shown.length} of ${total}${state.commitsTruncated ? "+" : ""} commits`
      : `${total}${state.commitsTruncated ? "+" : ""} commit${total === 1 ? "" : "s"}`;
  const header = (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        justifyContent: "space-between",
        gap: 8,
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: theme.colors.border,
      }}
    >
      <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 12.5, fontWeight: "600" }}>
        {jj ? <Text style={{ color: theme.colors.foregroundMuted, fontWeight: "500" }}>jj · </Text> : null}
        {heading}
      </Text>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
        {shown.some((c) => c.unrecorded) ? (
          <Text style={{ color: theme.colors.statusWarning, fontWeight: "600" }}>@ has unrecorded edits · </Text>
        ) : null}
        {position !== null ? `${position} · ` : ""}
        {count}
      </Text>
    </View>
  );
  const empty =
    shown.length === 0 ? (
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, paddingHorizontal: 10, paddingVertical: 8 }}>
        {state.revs != null ? "No commits in this range" : "No commits on this branch yet"}
      </Text>
    ) : null;
  const opened = shown.find((c) => c.sha === openSha) ?? null;
  const targetOf = (c: CommitInfo) => (jj && c.changeId ? c.changeId : c.sha);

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
      {header}
      {empty}
      {state.graph === true && shown.length > 0 ? (
        <>
          <CommitGraph commits={shown} jj={jj} openSha={openSha} onOpen={(sha) => setOpenSha(sha === openSha ? null : sha)} />
          {opened !== null ? (
            <View style={{ paddingHorizontal: 10, paddingBottom: 8, paddingTop: 4, gap: 4, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border }}>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                {opened.changeId ? `${opened.changeId} · ` : ""}
                {opened.shortSha} · {opened.subject || "(no description)"}
              </Text>
              <Changes props={{ target: targetOf(opened) }} />
            </View>
          ) : null}
        </>
      ) : (
        shown.map((c, idx) => {
          const isOpen = openSha === c.sha;
          return (
            <View key={c.sha} style={{ borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth, borderTopColor: theme.colors.border }}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: isOpen }}
                onPress={() => setOpenSha(isOpen ? null : c.sha)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  backgroundColor: c.workingCopy ? theme.colors.surface1 : undefined,
                }}
              >
                <Icon name={isOpen ? "ChevronDown" : "ChevronRight"} size={12} color={theme.colors.foregroundMuted} />
                <CommitLine commit={c} jj={jj} wrap={isOpen} />
              </Pressable>
              {isOpen ? (
                <View style={{ paddingHorizontal: 10, paddingBottom: 8, paddingTop: 4 }}>
                  <Changes props={{ target: targetOf(c) }} />
                </View>
              ) : null}
            </View>
          );
        })
      )}
    </View>
  );
}

/** A commit's ids, refs, subject and author on one line. */
function CommitLine({ commit: c, jj, wrap }: { commit: CommitInfo; jj: boolean; wrap: boolean }) {
  const { theme } = useUiRuntime();
  return (
    <>
      {c.changeId ? (
        <Text style={{ color: theme.colors.accent, fontFamily: "monospace", fontSize: 12, fontWeight: "700" }}>{c.changeId}</Text>
      ) : null}
      <Text style={{ color: c.changeId ? theme.colors.foregroundMuted : theme.colors.accent, fontFamily: "monospace", fontSize: 12 }}>
        {c.shortSha}
      </Text>
      <Text numberOfLines={wrap ? undefined : 1} style={{ color: theme.colors.foreground, fontSize: 12.5, flex: 1 }}>
        {c.workingCopy ? <Text style={{ color: theme.colors.statusSuccess, fontWeight: "700" }}>{jj ? "@ " : "HEAD "}</Text> : null}
        {(c.refs ?? []).map((ref) => (
          <Text key={ref} style={{ color: theme.colors.statusWarning, fontFamily: "monospace", fontSize: 11.5 }}>
            {ref}{" "}
          </Text>
        ))}
        {c.conflict ? <Text style={{ color: theme.colors.statusDanger, fontWeight: "700" }}>conflict </Text> : null}
        {c.divergent ? <Text style={{ color: theme.colors.statusWarning, fontWeight: "700" }}>divergent </Text> : null}
        {c.subject !== "" ? (
          <Text style={{ color: c.immutable ? theme.colors.foregroundMuted : theme.colors.foreground }}>{c.subject}</Text>
        ) : (
          <Text style={{ color: theme.colors.foregroundMuted, fontStyle: "italic" }}>(no description)</Text>
        )}
        {/* "empty" is jj's last record; edits on disk since then make it wrong. */}
        {c.empty && !c.unrecorded ? <Text style={{ color: theme.colors.foregroundMuted }}> · empty</Text> : null}
        {c.unrecorded ? (
          <Text style={{ color: theme.colors.statusWarning, fontWeight: "600" }}> · unrecorded edits</Text>
        ) : null}
      </Text>
      <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 11.5, maxWidth: 160 }}>
        {c.author}
        {c.authoredAt > 0 ? ` · ${relativeTime(c.authoredAt * 1000, Date.now())}` : ""}
      </Text>
    </>
  );
}

/**
 * The commits as a graph, drawn with paseo-jj's lane layout and canvas: each row a fixed height
 * over the canvas, which needs the rows to line up with its nodes.
 */
function CommitGraph({
  commits,
  jj,
  openSha,
  onOpen,
}: {
  commits: readonly CommitInfo[];
  jj: boolean;
  openSha: string | null;
  onOpen(sha: string): void;
}) {
  const { theme, compact } = useUiRuntime();
  const layout = useMemo(() => layoutGraph(commits.map((c) => ({ id: c.sha, parents: c.parents ?? [] }))), [commits]);
  const metrics: GraphMetrics = compact
    ? { laneWidth: 14, rowHeight: 36, inset: 10, groupGap: 18 }
    : { laneWidth: 16, rowHeight: 28, inset: 12, groupGap: 16 };
  const graphCommits = useMemo<GraphCommit[]>(
    () =>
      commits.map((c) => ({
        immutable: c.immutable === true,
        conflict: c.conflict === true,
        divergent: c.divergent === true,
        empty: c.empty === true && c.unrecorded !== true,
        current: c.workingCopy === true,
        // In git the checkout is the only working copy there is.
        workingCopies: c.workingCopies ?? (c.workingCopy ? ["HEAD"] : []),
        bookmarks: c.refs ?? [],
      })),
    [commits],
  );
  const hot = useMemo(() => new Set(commits.flatMap((c, row) => (c.sha === openSha ? [row] : []))), [commits, openSha]);
  const indent = graphWidth(layout.lanes, metrics);

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ minWidth: "100%" }}>
      {/* No vertical padding: the canvas is placed from this view's top edge and rows must line up with it. */}
      <View style={{ flex: 1, marginVertical: 4 }}>
        <GraphCanvas layout={layout} commits={graphCommits} metrics={metrics} theme={theme} hot={hot} background={theme.colors.surface2} />
        {commits.map((c, row) => {
          const node = layout.nodes[row]!;
          const gap = row > 0 && layout.nodes[row - 1]!.group !== node.group ? metrics.groupGap : 0;
          // Other workspaces' working copies: the canvas draws them hollow green, the row names them.
          const others = c.workingCopies ?? [];
          return (
            <Pressable
              key={c.sha}
              accessibilityRole="button"
              accessibilityState={{ selected: c.sha === openSha }}
              onPress={() => onOpen(c.sha)}
              style={{
                height: metrics.rowHeight,
                marginTop: gap,
                paddingLeft: indent + 4,
                paddingRight: 10,
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                backgroundColor: c.sha === openSha ? theme.colors.surface1 : undefined,
              }}
            >
              <CommitLine commit={c} jj={jj} wrap={false} />
              {jj && others.length > 0 && !c.workingCopy ? (
                <Text numberOfLines={1} style={{ color: theme.colors.statusSuccess, fontSize: 11, maxWidth: 120 }}>
                  {others.join(", ")}@
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

export function PullRequest({ props }: { props: Props }) {
  const { theme, agentId } = useUiRuntime();
  const projectRpc = useProjectRpc();
  const refParsed = parsePullRequestRef(props.pr);
  // Sent as written (a number or a string, as the RPC takes): the server parses it again, and a parsed
  // `owner/repo#12` is an object that would be a new dependency on every render.
  const ref = refParsed.ok && (typeof props.pr === "number" || typeof props.pr === "string") ? props.pr : null;
  const [state, setState] = useState<PullRequestResult | null>(null);

  useEffect(() => {
    if (!refParsed.ok) return;
    let live = true;
    void projectRpc.pullRequest({ agentId: agentId ?? "gallery", ref }).then((res) => {
      if (live) setState(res);
    });
    return () => {
      live = false;
    };
  }, [agentId, projectRpc, refParsed.ok, ref]);

  if (!refParsed.ok) return <ErrorLine message={refParsed.error} />;

  if (state === null) {
    return (
      <View style={{ padding: 10, borderRadius: 8, backgroundColor: theme.colors.surface2 }}>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>Reading pull request…</Text>
      </View>
    );
  }
  if (!state.ok) return <ErrorLine message={state.message} />;
  if (!state.pullRequest) {
    return (
      <View style={{ padding: 10, borderRadius: 8, backgroundColor: theme.colors.surface2 }}>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
          {state.lookup
            ? `No pull request for ${state.lookup}`
            : state.branch !== null
              ? `No pull request for ${state.branch}`
              : "No branch or bookmark here to find a pull request by: name one, as PullRequest(123), PullRequest(\"owner/repo#123\") or PullRequest(\"my-branch\")"}
        </Text>
      </View>
    );
  }

  const pr = state.pullRequest;
  const stateTone: Tone = pr.state === "merged" ? "info" : pr.state === "closed" ? "bad" : pr.state === "draft" ? "neutral" : "good";
  const attention = ATTENTION_LABEL[pr.attention];
  const attentionTone: Tone =
    pr.attention === "ready_to_merge"
      ? "good"
      : pr.attention === "conflicts" || pr.attention === "checks_failed" || pr.attention === "changes_requested" || pr.attention === "blocked"
        ? "bad"
        : "warn";
  const checksTone: Tone =
    pr.checks.state === "failing" ? "bad" : pr.checks.state === "passing" ? "good" : pr.checks.state === "pending" ? "warn" : "neutral";
  const reviewTone: Tone =
    pr.review.state === "approved" ? "good" : pr.review.state === "changes_requested" ? "bad" : "neutral";
  const open = pr.state === "open" || pr.state === "draft";
  const counts = checkCounts(pr.checks);
  const facts: { label: string; tone: Tone }[] = [
    { label: counts === "" ? CHECKS_LABEL[pr.checks.state] : `${CHECKS_LABEL[pr.checks.state]}: ${counts}`, tone: checksTone },
    { label: REVIEW_LABEL[pr.review.state], tone: reviewTone },
    ...(open ? [{ label: MERGEABILITY_LABEL[pr.mergeability], tone: (pr.mergeability === "mergeable" ? "good" : pr.mergeability === "unknown" ? "neutral" : "bad") as Tone }] : []),
    ...(pr.autoMerge ? [{ label: "Auto-merge on", tone: "info" as Tone }] : []),
  ];
  return (
    <View
      style={{
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        padding: 12,
        gap: 6,
      }}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <ExternalLink href={pr.url}>
            <Text style={{ color: theme.colors.accent, fontSize: 13.5, fontWeight: "600" }}>
              #{pr.number} {pr.title}
            </Text>
          </ExternalLink>
        </View>
        <Text style={{ color: toneColor(theme, stateTone), fontSize: 11.5, fontWeight: "600" }}>{PR_STATE_LABEL[pr.state]}</Text>
      </View>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
        {pr.headRef} → {pr.baseRef}
        {pr.updatedAt !== null ? ` · updated ${relativeTime(pr.updatedAt, Date.now())}` : ""}
      </Text>
      {attention !== null ? (
        <Text style={{ color: toneColor(theme, attentionTone), fontSize: 12.5, fontWeight: "600" }}>{attention}</Text>
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 2 }}>
        {facts.map((fact) => (
          <Text key={fact.label} style={{ color: toneColor(theme, fact.tone), fontSize: 12 }}>
            {fact.label}
          </Text>
        ))}
      </View>
      {pr.failedChecks.length > 0 ? (
        <View style={{ gap: 2 }}>
          {pr.failedChecks.slice(0, 10).map((check, idx) =>
            check.url !== null ? (
              <ExternalLink key={`${check.name}:${idx}`} href={check.url}>
                <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>✕ {check.name}</Text>
              </ExternalLink>
            ) : (
              <Text key={`${check.name}:${idx}`} style={{ color: theme.colors.statusDanger, fontSize: 12 }}>
                ✕ {check.name}
              </Text>
            ),
          )}
          {pr.failedChecks.length > 10 ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>and {pr.failedChecks.length - 10} more</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function Threads({ props }: { props: Props }) {
  const { theme, agentId } = useUiRuntime();
  const projectRpc = useProjectRpc();
  const parsedIds = parseThreadIds(props.ids);
  // The parse is a new object each render; keying the fetch on it re-fetched without end.
  const idsKey = JSON.stringify(parsedIds);
  const [state, setState] = useState<ThreadsResult | null>(null);

  useEffect(() => {
    if (!parsedIds.ok) return;
    let live = true;
    void projectRpc
      .threads({
        agentId: agentId ?? "gallery",
        ids: parsedIds.value ? [...parsedIds.value] : null,
      })
      .then((res) => {
        if (live) setState(res);
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- idsKey stands for parsedIds
  }, [agentId, idsKey, projectRpc]);

  if (!parsedIds.ok) return <ErrorLine message={parsedIds.error} />;
  if (state === null) {
    return (
      <View style={{ padding: 10, borderRadius: 8, backgroundColor: theme.colors.surface2 }}>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>Reading threads…</Text>
      </View>
    );
  }
  if (!state.ok) return <ErrorLine message={state.message} />;
  if (state.threads.length === 0) {
    return (
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
        {state.mode === "subthreads" ? "No subthreads" : "No threads"}
      </Text>
    );
  }

  return (
    <View style={{ gap: 6 }}>
      {state.threads.map((t) =>
        t.found ? (
          <View
            key={t.id}
            style={{
              borderRadius: 8,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface2,
              padding: 10,
              gap: 4,
            }}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600", flex: 1 }}>
                {t.title}
              </Text>
              <Text style={{ color: theme.colors.accent, fontSize: 11.5 }}>
                {threadStatusLabel(t)}
              </Text>
            </View>
            {t.lastMessage ? (
              <Text numberOfLines={2} style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                {previewText(t.lastMessage.text)}
              </Text>
            ) : null}
          </View>
        ) : (
          <ErrorLine key={t.id} message={`Thread ${t.id} not found`} />
        ),
      )}
      {state.truncated ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>Showing the {state.threads.length} most recent</Text>
      ) : null}
    </View>
  );
}

export function Environments() {
  const { theme, agentId } = useUiRuntime();
  const projectRpc = useProjectRpc();
  const [state, setState] = useState<EnvironmentsResult | null>(null);

  useEffect(() => {
    let live = true;
    void projectRpc.environments({ agentId: agentId ?? "gallery" }).then((res) => {
      if (live) setState(res);
    });
    return () => {
      live = false;
    };
  }, [agentId, projectRpc]);

  if (state === null) {
    return (
      <View style={{ padding: 10, borderRadius: 8, backgroundColor: theme.colors.surface2 }}>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>Reading environments…</Text>
      </View>
    );
  }
  if (!state.ok) return <ErrorLine message={state.message} />;

  return (
    <View style={{ gap: 6 }}>
      {state.environments.map((env) => (
        <View
          key={env.id}
          style={{
            borderRadius: 8,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface2,
            padding: 10,
            gap: 4,
          }}
        >
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>
              {env.name ?? env.id} {env.branch ? `(${env.branch})` : ""}
            </Text>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>
              {threadSummary(env)}
            </Text>
          </View>
          {env.path ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontFamily: "monospace", fontSize: 11.5 }}>
              {env.path}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

export function Acceptance({ props }: { props: Props }) {
  const { theme, openFile } = useUiRuntime();
  const parsed = useMemo(
    () => readAcceptance(props.criteria, props.columns),
    [props.criteria, props.columns],
  );
  if (!parsed.ok) return <ErrorLine message={parsed.error} />;
  const { report } = parsed;
  const verdict = acceptanceVerdict(report);

  return (
    <View style={{ gap: 8 }}>
      {report.title ? (
        <Text style={{ color: theme.colors.foreground, fontSize: 13.5, fontWeight: "600" }}>{report.title}</Text>
      ) : null}
      <View
        style={{
          padding: 10,
          borderRadius: 8,
          backgroundColor: theme.colors.surface2,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: theme.colors.border,
        }}
      >
        <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>
          {verdictLine(verdict)}
        </Text>
      </View>
      <View
        style={{
          borderRadius: 8,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: theme.colors.border,
          overflow: "hidden",
        }}
      >
        {report.criteria.map((crit, idx) => (
          <View
            key={idx}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 8,
              borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
              borderTopColor: theme.colors.border,
              gap: 4,
            }}
          >
            <Text style={{ color: theme.colors.foreground, fontSize: 12.5, fontWeight: "600" }}>
              {crit.name}
            </Text>
            {crit.detail ? (
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{crit.detail}</Text>
            ) : null}
            {crit.stated !== null ? (
              // The row says one thing and its own cells another: show the disagreement.
              <Text style={{ color: theme.colors.statusWarning, fontSize: 11.5 }}>
                Marked {crit.stated}, but its checks say {crit.own.status}
              </Text>
            ) : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {(crit.cells ?? [crit.own]).map((chk, cIdx) => {
                const color =
                  chk.status === "passed"
                    ? theme.colors.statusSuccess
                    : chk.status === "failed"
                      ? theme.colors.statusDanger
                      : chk.status === "claimed" || chk.status === "blocked"
                        ? theme.colors.statusWarning
                        : theme.colors.foregroundMuted;
                return (
                  <Text key={cIdx} style={{ color, fontSize: 11.5 }}>
                    {report.columns[cIdx] ? `${report.columns[cIdx]}: ` : ""}
                    {checkLabel(chk)}
                  </Text>
                );
              })}
            </View>
            {(crit.cells ?? [crit.own]).map((chk, cIdx) =>
              chk.note || chk.evidence.length > 0 ? (
                <View key={`proof:${cIdx}`} style={{ gap: 3 }}>
                  {chk.note ? (
                    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>
                      {crit.cells && report.columns[cIdx] ? `${report.columns[cIdx]}: ` : ""}
                      {chk.note}
                    </Text>
                  ) : null}
                  {chk.evidence.map((ev, eIdx) => (
                    <EvidenceLine key={eIdx} evidence={ev} openFile={openFile} />
                  ))}
                </View>
              ) : null,
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

/** What a check points at, as proof: a file opens at its line, a page in the browser, an image shows. */
function EvidenceLine({
  evidence,
  openFile,
}: {
  evidence: Evidence;
  openFile: ((path: string, line?: number) => boolean | Promise<boolean>) | null;
}) {
  const { theme } = useUiRuntime();
  const style = { color: theme.colors.accent, fontSize: 11.5, fontFamily: "monospace" } as const;
  switch (evidence.kind) {
    case "file":
      return (
        <Pressable onPress={() => void openFile?.(evidence.path, evidence.line ?? undefined)}>
          <Text style={style}>
            {evidence.label ?? `${evidence.path}${evidence.line !== null ? `:${evidence.line}` : ""}`}
          </Text>
        </Pressable>
      );
    case "url":
      return (
        <Pressable onPress={() => void openExternalUrl(evidence.url)}>
          <Text style={style}>{evidence.label ?? evidence.url}</Text>
        </Pressable>
      );
    case "image":
      return <LoadedImageView src={evidence.src} alt={evidence.label} height={140} />;
    case "text":
      return (
        <Text selectable style={{ color: theme.colors.foregroundMuted, fontSize: 11.5, fontFamily: "monospace" }}>
          {evidence.label ? `${evidence.label}: ` : ""}
          {evidence.text}
        </Text>
      );
  }
}

export function Compare({ props }: { props: Props }) {
  const { theme, compact } = useUiRuntime();
  const parsed = useMemo(() => readCompare(props.images), [props.images]);
  if (!parsed.ok) return <ErrorLine message={parsed.error} />;
  const { images } = parsed;
  if (images.length === 0) return <ErrorLine message="Compare has no images to show: each needs a src" />;

  return (
    <View style={{ flexDirection: compact ? "column" : "row", gap: 10 }}>
      {images.map((img, idx) => (
        <View
          key={idx}
          style={{
            flex: 1,
            borderRadius: 8,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface2,
            padding: 8,
            gap: 4,
          }}
        >
          <Text style={{ color: theme.colors.foreground, fontSize: 12, fontWeight: "600" }}>
            {img.label}
          </Text>
          <LoadedImageView src={img.src} alt={img.label} height={180} />
        </View>
      ))}
    </View>
  );
}

export function Transcript({ props }: { props: Props }) {
  const { theme, loadAudio, playAudio } = useUiRuntime();
  const parsed = useMemo(() => readTracks(props.tracks), [props.tracks]);
  const audioPath = optionalText(props.audio);
  const analysis = useMemo(() => (parsed.ok ? analyse(parsed.tracks) : null), [parsed]);
  if (!parsed.ok || analysis === null) return <ErrorLine message={parsed.ok ? "no tracks" : parsed.error} />;
  if (parsed.tracks.length === 0) return <ErrorLine message="Transcript has no tracks" />;

  return (
    <View style={{ gap: 8 }}>
      {audioPath && loadAudio && playAudio ? (
        <Pressable
          onPress={() => {
            void loadAudio(audioPath).then((res) => {
              if (res.ok) void playAudio(res.url);
            });
          }}
          style={{
            alignSelf: "flex-start",
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderRadius: 6,
            backgroundColor: theme.colors.accent,
          }}
        >
          <Icon name="Play" size={12} color={theme.colors.accentForeground} />
          <Text style={{ color: theme.colors.accentForeground, fontSize: 12, fontWeight: "600" }}>
            Play recording
          </Text>
        </Pressable>
      ) : null}
      {parsed.tracks.map((track, idx) => {
        const comp = idx > 0 && analysis ? analysis.comparisons[idx - 1] : null;
        return (
          <View
            key={idx}
            style={{
              borderRadius: 8,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface2,
              padding: 10,
              gap: 4,
            }}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 12.5, fontWeight: "600" }}>
                {track.name}
              </Text>
              {comp ? (
                <Text style={{ color: theme.colors.accent, fontSize: 11.5 }}>
                  {comp.wer !== null ? `WER ${formatWer(comp.wer)} · ` : ""}
                  {werCountsText(comp.counts)}
                </Text>
              ) : (
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>Reference</Text>
              )}
            </View>
            <Text selectable style={{ color: theme.colors.foreground, fontSize: 12.5, lineHeight: 19 }}>
              {track.words.map((w) => w.text).join(" ")}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export function Provenance({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const parsed = useMemo(
    () => readProvenance(props.stages, props.expected),
    [props.stages, props.expected],
  );
  if (!parsed.ok) return <ErrorLine message={parsed.error} />;
  const { provenance } = parsed;

  return (
    <View style={{ gap: 8 }}>
      {/* The verdict first: whether what's live is what was expected, and why not. */}
      <View
        style={{
          padding: 10,
          borderRadius: 8,
          gap: 4,
          backgroundColor: theme.colors.surface2,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: provenance.verdict.tone === "neutral" ? theme.colors.border : toneColor(theme, provenance.verdict.tone),
        }}
      >
        <Text style={{ color: toneColor(theme, provenance.verdict.tone), fontSize: 13, fontWeight: "600" }}>
          {provenance.verdict.title}
        </Text>
        {provenance.verdict.lines.map((line, idx) => (
          <Text key={idx} selectable style={{ color: toneMutedColor(theme, line.tone), fontSize: 12 }}>
            {line.text}
          </Text>
        ))}
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>{chainSummary(provenance)}</Text>
      </View>
      <View style={{ gap: 6 }}>
        {provenance.stages.map((stage, idx) => (
          <View
            key={idx}
            style={{
              padding: 10,
              borderRadius: 8,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface2,
              gap: 4,
            }}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>
                {idx + 1}. {stage.name}
              </Text>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>{stage.status}</Text>
            </View>
            {stage.facts.length > 0 ? (
              <Text selectable style={{ color: theme.colors.foregroundMuted, fontSize: 11.5, fontFamily: "monospace" }}>
                {stage.facts.map((f) => `${f.key}: ${f.value}`).join(" · ")}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}
