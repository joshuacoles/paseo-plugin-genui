import { describe, expect, it } from "vitest";
import { layoutSequence, SEQUENCE_MARKER_SIZE } from "./layout";
import { parseSequence } from "./sequence";

describe("sequence message layout", () => {
  it.each([
    ["A->>A: 保存当前设备和会话状态", 0],
    ["A->>B: Connect\nB->>B: Save session state", 1],
    ["A->>B: Connect\nA->>A: Save", 0],
  ] as const)(
    "keeps the label and loop on the canvas for %s",
    (source, index) => {
      const { columns, rows, width } = layoutSequence(parseSequence(`sequenceDiagram\n${source}`)!);
      const row = rows.at(-1)!;
      if (row.kind !== "message") throw new Error("Expected a self-message");
      expect(row.self).toBe(true);
      expect(row.width).toBeGreaterThanOrEqual(columns[index].width);
      expect(row.left).toBeGreaterThanOrEqual(0);
      expect(row.left + row.width).toBeLessThanOrEqual(width);
      expect(row.left + row.lineLeft).toBe(columns[index].centerX);
      expect(row.lineLeft + row.lineWidth).toBeLessThanOrEqual(row.width);
    },
  );
});

it.each([
  ["A->>B", "solid", "filled", true],
  ["B-->>A", "dashed", "filled", false],
  ["A->>A", "solid", "filled", false],
  ["B-)A", "solid", "async", false],
  ["A--)B", "dashed", "async", true],
  ["A-xB", "solid", "cross", true],
  ["B--xA", "dashed", "cross", false],
  ["A->B", "solid", "none", true],
  ["B-->A", "dashed", "none", false],
] as const)("routes %s to the receiving lifeline", (message, style, arrow, pointsRight) => {
  const diagram = parseSequence(`sequenceDiagram\nparticipant A\nparticipant B\n${message}: test`)!;
  const { rows, columns } = layoutSequence(diagram);
  const row = rows[0];
  if (row.kind !== "message") throw new Error("Expected a message");
  expect(row).toMatchObject({ style, arrow, pointsRight });
  const endpoint = row.left + row.lineLeft + (row.pointsRight ? row.lineWidth : 0);
  expect(endpoint).toBe(columns.find((column) => column.id === message.slice(-1))!.centerX);
});

it.each([
  ["A-xB", 1],
  ["B--xA", 0],
  ["A-xA", 0],
  ["B--xB", 1],
  ["A->>B", 1],
  ["B-->>A", 0],
] as const)("aligns the cross center or arrow tip with the receiver for %s", (message, receiver) => {
  const diagram = parseSequence(`sequenceDiagram\nparticipant A\nparticipant B\n${message}: test`)!;
  const { rows, columns } = layoutSequence(diagram);
  const row = rows[0];
  if (row.kind !== "message") throw new Error("Expected a message");
  const left = row.left + row.lineLeft + row.markerLeft;
  const target = columns[receiver].centerX;
  if (message.includes("x")) {
    expect(left + SEQUENCE_MARKER_SIZE / 2).toBe(target);
  } else {
    expect(receiver === 1 ? left + SEQUENCE_MARKER_SIZE : left).toBe(target);
  }
});

const parse = (body: string) => parseSequence(`sequenceDiagram\n${body}`)!;

describe("sequence parsing", () => {
  it("reads +/- before the receiver as activation, not as part of its id", () => {
    const { participants, events, skipped } = parse("A->>+B: open\nB-->>-A: done");
    expect(participants.map((participant) => participant.id)).toEqual(["A", "B"]);
    expect(events).toMatchObject([
      { from: "A", to: "B", text: "open" },
      { from: "B", to: "A", text: "done" },
    ]);
    expect(skipped).toEqual([]);
  });

  it.each([
    ["Web App->>API: hi", "Web App", "API", "filled"],
    ["web-xhr->>API: hi", "web-xhr", "API", "filled"],
    ["API-->>web-xhr: hi", "API", "web-xhr", "filled"],
    ["浏览器->>API: hi", "浏览器", "API", "filled"],
    ["A->>B: see http://x.test/a->b", "A", "B", "filled"],
  ])("finds the two ends of %s", (line, from, to, arrow) => {
    expect(parse(line).events).toMatchObject([{ kind: "message", from, to, arrow }]);
  });

  it("gives <<->> a head at both ends", () => {
    expect(parse("A<<-->>B: sync").events).toMatchObject([{ style: "dashed", arrow: "filled", both: true }]);
  });

  it("breaks labels at <br/>", () => {
    const { participants, events } = parse("participant A as Web<br>app\nNote over A: one<br/>two");
    expect(participants[0].label).toBe("Web\napp");
    expect(events[0]).toMatchObject({ text: "one\ntwo" });
  });

  it("keeps blocks and their branches, and doesn't let a rect's end close the block around it", () => {
    const { events } = parse(
      "alt cache hit\nrect rgb(0, 0, 0)\nA->>B: x\nend\nelse miss\nB->>A: y\nend\nA->>B: z",
    );
    expect(events.map((event) => event.kind)).toEqual([
      "block-start", "message", "block-branch", "message", "block-end", "message",
    ]);
    expect(events[0]).toMatchObject({ label: "alt", text: "cache hit" });
  });
});

describe("sequence placement", () => {
  const layout = (body: string) => layoutSequence(parse(`participant A\nparticipant B\nparticipant C\n${body}`));
  const center = (result: ReturnType<typeof layout>, id: string) =>
    result.columns.find((column) => column.id === id)!.centerX;
  const note = (result: ReturnType<typeof layout>) => {
    const row = result.rows[0];
    if (row.kind !== "note") throw new Error("Expected a note");
    return row;
  };

  it("spans a note over every lifeline it names", () => {
    const result = layout("Note over A,C: shared");
    expect(note(result).left).toBeLessThan(center(result, "A"));
    expect(note(result).left + note(result).width).toBeGreaterThan(center(result, "C"));
  });

  it.each(["A", "B", "C"])("puts side notes beside %s, clear of its neighbours and on the canvas", (id) => {
    for (const side of ["left", "right"]) {
      const result = layout(`Note ${side} of ${id}: a fairly long remark about this`);
      const { left, width } = note(result);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + width).toBeLessThanOrEqual(result.width);
      for (const column of result.columns) {
        expect(column.centerX <= left || column.centerX >= left + width).toBe(true);
      }
      expect(side === "left" ? left + width < center(result, id) : left > center(result, id)).toBe(true);
    }
  });

  it("moves neighbours apart to fit what is said between them", () => {
    const short = layout("A->>B: hi");
    const long = layout("A->>B: Submit bid (write count 1)");
    expect(center(long, "B") - center(long, "A")).toBeGreaterThan(center(short, "B") - center(short, "A"));
    expect(center(long, "C") - center(long, "B")).toBe(center(short, "C") - center(short, "B"));
  });

  it("counts the frames open around each row", () => {
    const { rows } = layout("loop a\nopt b\nA->>B: x\nend\nend\nA->>B: y");
    expect(rows.map((row) => row.frames)).toEqual([1, 2, 2, 2, 1, 0]);
  });
});
