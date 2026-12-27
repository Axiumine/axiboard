// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-graph-layout.js — pure DAG lane assignment for the Git Graph tab.
//
// Turns an ordered Commit[] (already sorted by whichever commit order the
// caller asked git for — date / author-date / topo — and already carrying
// any stash/Uncommitted pseudo-commits already merged in) into one
// lane/colour/edge assignment per commit. No DOM, no window, no git: this
// file only ever looks at `hash`/`parents`, so it loads unchanged in a
// <script> tag or in plain node for tests. The one global it installs is
// `computeGitGraphLayout` — the exact name `git-graph-render.js`'s own
// fallback layout already probes for (`typeof computeGitGraphLayout ===
// 'function'`), so this file simply "arrives" once loaded, no wiring needed.
//
// Algorithm (one top-to-bottom pass, newest row first — exactly the order
// `git log` already returns):
//   - a lane "awaits" the hash of the commit it expects to reach further
//     down; a commit nothing awaits is a new tip (allocate the lowest free
//     lane index and the next palette colour);
//   - a commit awaited by exactly one lane continues in that lane, same
//     colour — this is what keeps one line of history one consistent colour;
//   - a commit awaited by several lanes at once (independent lines
//     reconverging) keeps the first-parent-descending lane's colour and
//     frees the others, rewriting their already-recorded edges to merge into
//     the winner instead of letting mainline colour jump to whichever lane
//     happened to have the lower index;
//   - a merge commit's non-first parents either draw straight into whatever
//     lane already awaits that parent (no new column — the common
//     trunk-based-workflow case) or open a fresh 'branch-out' lane when
//     nothing does yet.
// Every edge object stays live inside the row that owns it; a later
// convergence corrects that exact object's `toLane`/`style` in place, never
// a copy. That is also what makes "Load More" cheap and exactly equivalent
// to laying out the combined window from scratch: the previous page's rows
// are never rebuilt, only (rarely) mutated in place, when a convergence that
// started on the previous page finally resolves on the new one.

type LayoutEdge = { parentHash: string; toLane: number; viaLane: number; style: 'same-lane' | 'branch-out' | 'merge-in' };
type LayoutRow = { hash: string; lane: number; colorIndex: number; edges: LayoutEdge[]; row: number };
type LayoutCommit = { hash: string; parents: string[] };

type LaneKind = 'first-parent' | 'branch-out';
type LaneInfo = { kind: LaneKind; color: number; pendingEdges: LayoutEdge[] };
/** What a layout leaves for the next page's call (`.state` of the returned array, `priorState` of the options). */
type LayoutState = {
  activeLanes: Map<number, LaneInfo>;
  awaited: Map<string, Set<number>>;
  freeLanes: number[];
  nextNewLane: number;
  colorCounter: number;
};
type LayoutOptions = { firstParentOnly?: boolean; paletteSize?: number; priorState?: LayoutState | null };

const DEFAULT_PALETTE_SIZE = 12;

function toHash(value: unknown): string {
  return value == null ? '' : String(value);
}

// Reverse index: which lanes currently await a given hash. Kept as its own
// tiny object (not inlined) so the incremental-append snapshot/restore below
// has one obvious place to copy from/into.
function makeAwaitedIndex() {
  const byHash = new Map<string, Set<number>>();
  return {
    add(hash: string, lane: number) {
      let lanes = byHash.get(hash);
      if (!lanes) {
        lanes = new Set();
        byHash.set(hash, lanes);
      }
      lanes.add(lane);
    },
    lanesFor(hash: string): number[] {
      const lanes = byHash.get(hash);
      return lanes ? Array.from(lanes) : [];
    },
    clear(hash: string) {
      byHash.delete(hash);
    },
    snapshot(): Map<string, Set<number>> {
      const copy = new Map<string, Set<number>>();
      for (const [hash, lanes] of byHash) copy.set(hash, new Set(lanes));
      return copy;
    },
    restore(snapshot: Map<string, Set<number>>) {
      byHash.clear();
      for (const [hash, lanes] of snapshot) byHash.set(hash, new Set(lanes));
    },
  };
}

/** An awaited lane is an active one: a `priorState` that says otherwise is refused. */
function laneOf(activeLanes: Map<number, LaneInfo>, lane: number): LaneInfo {
  const info = activeLanes.get(lane);
  if (!info) throw new Error(`Lane ${lane} is not active`);
  return info;
}

// Prefer a first-parent-descending lane among those awaiting the same hash
// (mainline colour continuity through a convergence); only when none of
// them are first-parent does the lowest lane index win. A tie within
// either pool also falls back to the lowest index, so the result never
// depends on Set/array insertion order.
function chooseConvergenceWinner(lanes: number[], activeLanes: Map<number, LaneInfo>): number {
  let pool = lanes.filter((lane) => laneOf(activeLanes, lane).kind === 'first-parent');
  if (!pool.length) pool = lanes;
  let winner = pool[0];
  for (let i = 1; i < pool.length; i++) if (pool[i] < winner) winner = pool[i];
  return winner;
}

function lowestOf(lanes: number[]): number {
  let best = lanes[0];
  for (let i = 1; i < lanes.length; i++) if (lanes[i] < best) best = lanes[i];
  return best;
}

/** A copy of the lanes that shares no list of edges with them (the edges themselves stay the rows' own). */
function copyLanes(lanes: Map<number, LaneInfo>): Map<number, LaneInfo> {
  return new Map(Array.from(lanes, ([lane, info]) => [lane, { kind: info.kind, color: info.color, pendingEdges: info.pendingEdges.slice() }]));
}

/** The lanes of a layout under way, from where `prior` left off, and what hands them out. */
function createLanes(paletteSize: number, prior: LayoutState | null) {
  // lane -> { kind: 'first-parent'|'branch-out', color, pendingEdges: Edge[] }
  const activeLanes = prior ? copyLanes(prior.activeLanes) : new Map<number, LaneInfo>();
  const awaited = makeAwaitedIndex();
  if (prior) awaited.restore(prior.awaited);
  // Free-lane pool stays a small unsorted array: concurrent lane counts are
  // "rarely more than a few dozen even in busy repos", so a
  // linear min-scan on allocate is simpler than a heap and negligible next
  // to the O(N) main pass.
  const freeLanes: number[] = prior ? prior.freeLanes.slice() : [];
  let nextNewLane = prior ? prior.nextNewLane : 0;
  let colorCounter = prior ? prior.colorCounter : 0;

  return {
    activeLanes,
    awaited,
    allocateLane(): number {
      if (freeLanes.length) {
        const lowest = lowestOf(freeLanes);
        freeLanes.splice(freeLanes.indexOf(lowest), 1);
        return lowest;
      }
      const lane = nextNewLane;
      nextNewLane += 1;
      return lane;
    },
    freeLane(lane: number) {
      activeLanes.delete(lane);
      freeLanes.push(lane);
    },
    nextColorIndex(): number {
      const value = colorCounter % paletteSize;
      colorCounter += 1;
      return value;
    },
    state(): LayoutState {
      return { activeLanes: copyLanes(activeLanes), awaited: awaited.snapshot(), freeLanes: freeLanes.slice(), nextNewLane, colorCounter };
    },
  };
}

type Lanes = ReturnType<typeof createLanes>;
type Place = { lane: number; colorIndex: number };

/** The lane and colour of a commit: those of a lane that awaits it, or a new tip's. */
function placeCommit(lanes: Lanes, hash: string): Place {
  const awaiting = lanes.awaited.lanesFor(hash);
  if (awaiting.length === 0) {
    // A brand-new tip (a branch head, or simply the top of the loaded
    // window) — starts life tagged 'first-parent': it has no
    // merge-derived origin yet, so a later convergence should not treat
    // it as the "lesser" side.
    const lane = lanes.allocateLane();
    return { lane, colorIndex: lanes.nextColorIndex() };
  }
  const lane = chooseConvergenceWinner(awaiting, lanes.activeLanes);
  const colorIndex = laneOf(lanes.activeLanes, lane).color;
  for (const loser of awaiting) {
    if (loser === lane) continue;
    const info = laneOf(lanes.activeLanes, loser);
    for (const edge of info.pendingEdges) {
      edge.toLane = lane;
      edge.style = 'merge-in';
    }
    lanes.freeLane(loser);
  }
  lanes.awaited.clear(hash);
  return { lane, colorIndex };
}

/** The edge to a parent after the first: into a lane that awaits it already, else down a new one. */
function branchEdge(lanes: Lanes, parentHash: string): LayoutEdge {
  const already = lanes.awaited.lanesFor(parentHash);
  if (already.length) {
    // Some other lane already awaits this parent (the common
    // trunk-based-workflow case) — draw straight into it, no new
    // column, `activeLanes` otherwise unchanged. This edge is
    // still recorded in that lane's `pendingEdges` so a later
    // convergence that demotes the lane also corrects this edge.
    const reuseLane = lowestOf(already);
    const edge: LayoutEdge = { parentHash, toLane: reuseLane, viaLane: reuseLane, style: 'branch-out' };
    laneOf(lanes.activeLanes, reuseLane).pendingEdges.push(edge);
    return edge;
  }
  const newLane = lanes.allocateLane();
  const edge: LayoutEdge = { parentHash, toLane: newLane, viaLane: newLane, style: 'branch-out' };
  lanes.activeLanes.set(newLane, { kind: 'branch-out', color: lanes.nextColorIndex(), pendingEdges: [edge] });
  lanes.awaited.add(parentHash, newLane);
  return edge;
}

/** A commit's edges toward its parents, the lanes moved on to await them. */
function parentEdges(lanes: Lanes, parents: string[], { lane, colorIndex }: Place, firstParentOnly: boolean): LayoutEdge[] {
  if (parents.length === 0) {
    // Root commit reached within the loaded window, or a shallow-clone
    // boundary commit — the two are structurally identical
    // here, deliberately: this lane simply has nowhere further to go.
    lanes.freeLane(lane);
    return [];
  }
  const firstEdge: LayoutEdge = { parentHash: parents[0], toLane: lane, viaLane: lane, style: 'same-lane' };
  lanes.activeLanes.set(lane, { kind: 'first-parent', color: colorIndex, pendingEdges: [firstEdge] });
  lanes.awaited.add(parents[0], lane);
  const others = firstParentOnly ? [] : parents.slice(1);
  return [firstEdge, ...others.map((parentHash) => branchEdge(lanes, parentHash))];
}

/**
 * (commits, order, options?) -> laneAssignments
 *
 * `order` is accepted to match the frozen call shape but never
 * inspected here — commits arrive pre-sorted by whichever order the caller
 * asked git for ('date' | 'author-date' | 'topo'); this algorithm just
 * walks them top to bottom, whatever that order is.
 *
 * `options` (all optional):
 *   firstParentOnly — when true, every parent after the first is ignored
 *     entirely (no lane, no edge) for a repo's "Only Follow First Parent"
 *     view, instead of leaving dangling branch-out lanes that this loaded
 *     window's --first-parent history can never resolve.
 *   paletteSize — colours cycle mod this size (default 12, matching the
 *     default 12-lane palette). Purely a modulus for `colorIndex`;
 *     this file never touches an actual colour value.
 *   priorState — the `.state` a previous call returned, to lay out a
 *     "Load More" page's new commits only, continuing exactly where the
 *     previous call left off.
 *
 * Returns a plain Array, one entry per input commit, same order:
 *   { hash, lane, colorIndex, edges, row }
 * where `edges` are that commit's own outgoing edges toward its parents:
 *   { parentHash, toLane, viaLane, style: 'same-lane' | 'branch-out' | 'merge-in' }
 * `viaLane` is the lane the edge runs down; `toLane` is where the parent
 * ends up (they differ once a convergence merges that lane into another).
 * The array also carries a non-enumerable `.state` for the next
 * incremental call — plain iteration, `.length`, `JSON.stringify`, etc. of
 * the array are unaffected by it.
 */
function computeGitGraphLayout(commits: LayoutCommit[], order?: string, options?: LayoutOptions): LayoutRow[] {
  const opts: LayoutOptions = options || {};
  const firstParentOnly = !!opts.firstParentOnly;
  const paletteSize = Number(opts.paletteSize) > 0 ? Number(opts.paletteSize) : DEFAULT_PALETTE_SIZE;
  const lanes = createLanes(paletteSize, opts.priorState || null);
  const list: LayoutCommit[] = Array.isArray(commits) ? commits : [];
  const rows: LayoutRow[] = [];

  for (let i = 0; i < list.length; i++) {
    const commit: Partial<LayoutCommit> = list[i] || {};
    const hash = toHash(commit.hash);
    const parents = Array.isArray(commit.parents) ? commit.parents.map(toHash) : [];
    const place = placeCommit(lanes, hash);
    const edges = parentEdges(lanes, parents, place, firstParentOnly);
    rows.push({ hash, lane: place.lane, colorIndex: place.colorIndex, edges, row: i });
  }

  Object.defineProperty(rows, 'state', { value: lanes.state(), enumerable: false, configurable: true });
  return rows;
}

export type { LayoutEdge, LayoutRow, LayoutCommit, LayoutState, LayoutOptions };

export { computeGitGraphLayout };
