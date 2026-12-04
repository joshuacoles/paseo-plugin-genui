// Vendored from paseo-jj (shared/graph.ts at 164c329): the same lane layout, so Commits draws
// graphs the way the jj panel does. Keep in step with that file rather than editing it here.
/**
 * Lane layout for a commit DAG listed children-before-parents, as `jj log` prints it.
 *
 * Lanes are allocated the way `git log --graph` does: a commit lands in the leftmost lane waiting
 * for it, its first visible parent keeps that lane, and further parents join a lane already waiting
 * for them or open a new one. The result is one node per commit and one edge per visible
 * parent link, so the client can draw each edge as a single continuous shape.
 */

export interface GraphInput {
  readonly id: string;
  readonly parents: readonly string[];
}

export interface GraphNode {
  readonly lane: number;
  /**
   * Where the stub for parents outside the displayed set runs, or null when every parent is shown.
   * A commit with no shown parents runs it down its own lane. One that also has shown parents
   * bends it out into a lane of its own, held free through the next row, so it is not drawn over
   * the edge to a shown parent; `jj log` likewise gives the `~` its own column.
   */
  readonly elidedLane: number | null;
  /**
   * Index of the connected group this row belongs to. A new group starts when every lane above
   * has ended, so nothing connects the row to anything drawn before it; `jj log` separates such
   * groups with a blank line.
   */
  readonly group: number;
}

export interface GraphEdge {
  readonly fromRow: number;
  readonly toRow: number;
  readonly fromLane: number;
  readonly toLane: number;
  /**
   * The lane the link travels down: reserved for it from the child's row to the parent's row, so
   * no other node sits in it. A first parent travels in the child's lane and bends into the parent
   * at its row; a merge's further parent bends out of the child at once.
   */
  readonly viaLane: number;
}

export interface GraphLayout {
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
  readonly lanes: number;
  readonly groups: number;
}

/** Holds a lane for an elided stub; no commit id can match it. */
const STUB = "\0stub";

export function layoutGraph(commits: readonly GraphInput[]): GraphLayout {
  const rowOf = new Map(commits.map((commit, row) => [commit.id, row]));
  const lanes: (string | null)[] = [];
  const nodes: GraphNode[] = [];
  const vias: number[][] = [];
  let group = 0;

  const firstFree = (): number => {
    const index = lanes.indexOf(null);
    return index >= 0 ? index : lanes.push(null) - 1;
  };

  for (const commit of commits) {
    if (nodes.length > 0 && lanes.every((slot) => slot === null || slot === STUB)) group++;
    // Stubs held through this row are released once it has placed everything it needs.
    const heldStubs = lanes.flatMap((slot, index) => (slot === STUB ? [index] : []));
    const parents = commit.parents.filter((parent) => rowOf.has(parent));
    let lane = lanes.indexOf(commit.id);
    if (lane < 0) lane = firstFree();
    for (let index = 0; index < lanes.length; index++) {
      if (lanes[index] === commit.id && index !== lane) lanes[index] = null;
    }
    lanes[lane] = parents[0] ?? null;
    const via = parents.length > 0 ? [lane] : [];
    for (const parent of parents.slice(1)) {
      let reserved = lanes.indexOf(parent);
      if (reserved < 0) {
        reserved = firstFree();
        lanes[reserved] = parent;
      }
      via.push(reserved);
    }
    vias.push(via);
    let elidedLane: number | null = null;
    if (parents.length < commit.parents.length) {
      if (parents.length === 0) {
        elidedLane = lane;
      } else {
        // The first free lane to the right, so the stub's bend crosses as little as it can.
        const free = lanes.findIndex((slot, index) => index > lane && slot === null);
        elidedLane = free >= 0 ? free : lanes.length;
        lanes[elidedLane] = STUB;
      }
    }
    for (const index of heldStubs) lanes[index] = null;
    while (lanes.length > 0 && lanes[lanes.length - 1] === null) lanes.pop();
    nodes.push({ lane, elidedLane, group });
  }

  const edges: GraphEdge[] = [];
  commits.forEach((commit, row) => {
    commit.parents
      .filter((parent) => rowOf.has(parent))
      .forEach((parent, index) => {
        const target = rowOf.get(parent)!;
        edges.push({
          fromRow: row,
          toRow: target,
          fromLane: nodes[row].lane,
          toLane: nodes[target].lane,
          viaLane: vias[row][index],
        });
      });
  });

  return { nodes, edges, lanes: Math.max(1, ...nodes.map((node) => Math.max(node.lane, node.elidedLane ?? 0) + 1)), groups: group + 1 };
}
