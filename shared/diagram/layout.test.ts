import { describe, expect, it } from "vitest";
import { parseFlowchart } from "./flowchart";
import { layoutFlowchart, type FlowLayout } from "./layout";

// Two stacks off one root that meet again: the right-hand edge into the merge skips a layer.
const merge = (direction: string) =>
  layoutFlowchart(
    parseFlowchart(
      `flowchart ${direction}\n  M[master] --> L1[Let each Playwright worker drive its own Onboarding company]\n  L1 --> L2[Give the cross-tenant specs a company of their own]\n  M --> O[Strip the rspack dev-server overlay]\n  L2 --> W((merge))\n  O --> W`,
    )!,
  );

const overlaps = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width - 1 && b.x + 1 < a.x + a.width && a.y < b.y + b.height - 1 && b.y + 1 < a.y + a.height;

function problems(layout: FlowLayout): string[] {
  const found: string[] = [];
  for (const edge of layout.edges) {
    for (const seg of edge.segments) {
      if (seg.x < 0 || seg.y < 0 || seg.x + seg.width > layout.width + 1 || seg.y + seg.height > layout.height + 1) {
        found.push(`${edge.from}->${edge.to} leaves the canvas`);
      }
      for (const node of layout.nodes) {
        if (node.id !== edge.from && node.id !== edge.to && overlaps(seg, node)) {
          found.push(`${edge.from}->${edge.to} crosses ${node.id}`);
        }
      }
    }
  }
  return found;
}

describe("layoutFlowchart", () => {
  for (const direction of ["TD", "BT", "LR", "RL"]) {
    it(`routes an edge that skips a layer around the boxes (${direction})`, () => {
      const layout = merge(direction);
      expect(problems(layout)).toEqual([]);
      const skip = layout.edges.find((edge) => edge.from === "O" && edge.to === "W")!;
      expect(skip.segments).toHaveLength(5);
    });
  }

  it("lands a bottom-to-top lane edge on the target's lower side, pointing up", () => {
    const layout = merge("BT");
    const w = layout.nodes.find((node) => node.id === "W")!;
    const skip = layout.edges.find((edge) => edge.from === "O" && edge.to === "W")!;
    expect(skip.arrowAt).toEqual({ x: w.x + w.width / 2, y: w.y + w.height, direction: "up" });
  });
});
