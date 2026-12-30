/**
 * Mermaid `sequenceDiagram` subset. Same rules as the flowchart parser: pure,
 * synchronous, and honest about the lines it does not interpret.
 */

export type MessageStyle = "solid" | "dashed";
export type ArrowHead = "none" | "cross" | "filled" | "async";

export interface SeqParticipant {
  id: string;
  label: string;
  actor: boolean;
}

export type NotePlacement = "over" | "left" | "right";

export type SeqEvent =
  | {
      kind: "message";
      from: string;
      to: string;
      text: string;
      style: MessageStyle;
      arrow: ArrowHead;
      /** `<<->>`: a head at the sender's end as well. */
      both?: boolean;
    }
  | { kind: "note"; placement: NotePlacement; over: string[]; text: string }
  /** `loop`, `alt`, `opt`…, its `else`/`and`/`option` branches, and its `end`. */
  | { kind: "block-start"; label: string; text: string }
  | { kind: "block-branch"; label: string; text: string }
  | { kind: "block-end" };

export interface SequenceDiagram {
  participants: SeqParticipant[];
  events: SeqEvent[];
  skipped: string[];
}

const HEADER = /^\s*sequenceDiagram\s*$/i;
const PARTICIPANT = /^(?:create\s+)?(participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/i;
const NOTE = /^note\s+(over|left\s+of|right\s+of)\s+([^:]+?)\s*:\s*(.*)$/i;

/**
 * Sender, arrow, receiver, text. The first arrow in the line wins, longest token first so `-->>` is
 * never read as `-->`, and the receiver may not hold a `->` so an id like `web-xhr` is not cut at its
 * `-x`. The `+`/`-` before the receiver is Mermaid's activation shorthand, not part of its id.
 */
const MESSAGE =
  /^([^<>:;,]+?)\s*(<<-->>|<<->>|-->>|->>|--\)|--x|-->|-\)|-x|->)\s*[+-]?\s*((?:(?!->)[^<>:;,])+?)\s*:\s*(.*)$/i;

const ARROWS: Record<string, { style: MessageStyle; arrow: ArrowHead; both?: boolean }> = {
  "<<-->>": { style: "dashed", arrow: "filled", both: true },
  "<<->>": { style: "solid", arrow: "filled", both: true },
  "--)": { style: "dashed", arrow: "async" },
  "-->>": { style: "dashed", arrow: "filled" },
  "--x": { style: "dashed", arrow: "cross" },
  "-->": { style: "dashed", arrow: "none" },
  "->>": { style: "solid", arrow: "filled" },
  "-)": { style: "solid", arrow: "async" },
  "-x": { style: "solid", arrow: "cross" },
  "->": { style: "solid", arrow: "none" },
};

const BLOCK_START = /^(loop|alt|opt|par|critical|break)\b\s*(.*)$/i;
const BLOCK_BRANCH = /^(else|and|option)\b\s*(.*)$/i;
/** Colour only: nothing is drawn for them, but their `end` must not close the block around them. */
const TINT = /^(rect|box)\b/i;
const END = /^end$/i;
const IGNORED = /^(activate|deactivate|autonumber|destroy)\b/i;

const label = (raw: string) => raw.replace(/<br\s*\/?>/gi, "\n").trim();

export function parseSequence(source: string): SequenceDiagram | null {
  const lines = source.split("\n");
  if (!lines.some((line) => HEADER.test(line))) return null;

  const participants = new Map<string, SeqParticipant>();
  const events: SeqEvent[] = [];
  const skipped: string[] = [];
  const open: ("block" | "tint")[] = [];
  let started = false;

  const mention = (id: string) => {
    if (!participants.has(id)) participants.set(id, { id, label: id, actor: false });
  };

  for (const original of lines) {
    const line = original.replace(/%%.*$/, "").trim();
    if (line.length === 0) continue;
    if (HEADER.test(line)) {
      started = true;
      continue;
    }
    if (!started) continue;

    const declared = PARTICIPANT.exec(line);
    if (declared) {
      participants.set(declared[2], {
        id: declared[2],
        label: label(declared[3] ?? declared[2]),
        actor: declared[1].toLowerCase() === "actor",
      });
      continue;
    }

    const note = NOTE.exec(line);
    if (note) {
      const placement = note[1].toLowerCase().split(/\s/)[0] as NotePlacement;
      const over = note[2]
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name.length > 0);
      for (const name of over) mention(name);
      events.push({ kind: "note", placement, over, text: label(note[3]) });
      continue;
    }

    const start = BLOCK_START.exec(line);
    if (start) {
      open.push("block");
      events.push({ kind: "block-start", label: start[1].toLowerCase(), text: label(start[2]) });
      continue;
    }
    const branch = BLOCK_BRANCH.exec(line);
    if (branch && open.includes("block")) {
      events.push({ kind: "block-branch", label: branch[1].toLowerCase(), text: label(branch[2]) });
      continue;
    }
    if (END.test(line)) {
      if (open.pop() === "block") events.push({ kind: "block-end" });
      continue;
    }
    if (TINT.test(line)) {
      open.push("tint");
      skipped.push(original.trim());
      continue;
    }

    const message = IGNORED.test(line) ? null : MESSAGE.exec(line);
    if (!message) {
      skipped.push(original.trim());
      continue;
    }

    const [, from, token, to, said] = message;
    // Order of first appearance is the column order Mermaid uses.
    mention(from);
    mention(to);
    events.push({ kind: "message", from, to, text: label(said), ...ARROWS[token.toLowerCase()] });
  }

  return { participants: [...participants.values()], events, skipped };
}
