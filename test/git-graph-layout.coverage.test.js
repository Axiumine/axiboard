// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The TypeScript source of git-graph-layout, loaded as it is (the other tests run its classic copy).
const test = require('node:test');
const assert = require('node:assert/strict');

const { computeGitGraphLayout } = require('../shared/src/git-graph-layout.ts');

// Commits newest first, as `git log` lists them.
const commit = (hash, ...parents) => ({ hash, parents });
const summary = (rows) => rows.map((r) => ({ hash: r.hash, lane: r.lane, color: r.colorIndex, edges: r.edges.map((e) => `${e.parentHash}:${e.toLane}/${e.viaLane}:${e.style}`) }));
const lanes = (rows) => Object.fromEntries(rows.map((r) => [r.hash, r.lane]));

test('a linear history stays in one lane and one colour', () => {
  const rows = computeGitGraphLayout([commit('c3', 'c2'), commit('c2', 'c1'), commit('c1')], 'date');
  assert.deepEqual(summary(rows), [
    { hash: 'c3', lane: 0, color: 0, edges: ['c2:0/0:same-lane'] },
    { hash: 'c2', lane: 0, color: 0, edges: ['c1:0/0:same-lane'] },
    { hash: 'c1', lane: 0, color: 0, edges: [] },
  ]);
  assert.deepEqual(
    rows.map((r) => r.row),
    [0, 1, 2],
  );
});

test('two tips that meet at one commit: the lower lane wins and the other merges into it', () => {
  const rows = computeGitGraphLayout([commit('t1', 'x'), commit('t2', 'x'), commit('x')], 'date');
  assert.deepEqual(summary(rows), [
    { hash: 't1', lane: 0, color: 0, edges: ['x:0/0:same-lane'] },
    { hash: 't2', lane: 1, color: 1, edges: ['x:0/1:merge-in'] },
    { hash: 'x', lane: 0, color: 0, edges: [] },
  ]);
});

test('a merge commit opens a branch-out lane for a parent nothing awaits, which merges back later', () => {
  const rows = computeGitGraphLayout([commit('m', 'a', 'b'), commit('a', 'r'), commit('b', 'r'), commit('r')], 'date');
  assert.deepEqual(summary(rows), [
    { hash: 'm', lane: 0, color: 0, edges: ['a:0/0:same-lane', 'b:1/1:branch-out'] },
    { hash: 'a', lane: 0, color: 0, edges: ['r:0/0:same-lane'] },
    { hash: 'b', lane: 1, color: 1, edges: ['r:0/1:merge-in'] },
    { hash: 'r', lane: 0, color: 0, edges: [] },
  ]);
});

test('a merge parent some lane already awaits is drawn straight into that lane, with no new column', () => {
  const rows = computeGitGraphLayout([commit('t', 'p'), commit('m', 'a', 'p'), commit('a', 'p'), commit('p')], 'date');
  assert.deepEqual(summary(rows), [
    { hash: 't', lane: 0, color: 0, edges: ['p:0/0:same-lane'] },
    { hash: 'm', lane: 1, color: 1, edges: ['a:1/1:same-lane', 'p:0/0:branch-out'] },
    { hash: 'a', lane: 1, color: 1, edges: ['p:0/1:merge-in'] },
    { hash: 'p', lane: 0, color: 0, edges: [] },
  ]);
});

test('a lane going down by first parents keeps its colour through a convergence with a branch-out lane', () => {
  // Lane 1 (branch-out, opened by the merge) and lane 0 (first parent of a) both wait for h.
  const rows = computeGitGraphLayout([commit('m', 'a', 'h'), commit('a', 'h'), commit('h')], 'date');
  assert.deepEqual(summary(rows), [
    { hash: 'm', lane: 0, color: 0, edges: ['a:0/0:same-lane', 'h:0/1:merge-in'] },
    { hash: 'a', lane: 0, color: 0, edges: ['h:0/0:same-lane'] },
    { hash: 'h', lane: 0, color: 0, edges: [] },
  ]);
});

test('with no first-parent lane among those waiting, the branch-out lane that owns the commit takes it', () => {
  const rows = computeGitGraphLayout([commit('m', 'a', 'b'), commit('a'), commit('b')], 'date');
  assert.deepEqual(lanes(rows), { m: 0, a: 0, b: 1 });
  assert.equal(rows[2].colorIndex, 1);
});

test('the lowest lane wins a tie, whichever order the lanes started waiting', () => {
  // Lane 0 starts waiting for h before lane 1 does ...
  const upward = computeGitGraphLayout([commit('t0', 'h'), commit('t1', 'h'), commit('h')], 'date');
  assert.deepEqual(lanes(upward), { t0: 0, t1: 1, h: 0 });
  // ... and here lane 1 does before lane 0.
  const downward = computeGitGraphLayout([commit('t0', 'x0'), commit('t1', 'h'), commit('x0', 'h'), commit('h')], 'date');
  assert.deepEqual(lanes(downward), { t0: 0, t1: 1, x0: 0, h: 0 });
  assert.equal(downward[3].colorIndex, 0);
  assert.deepEqual(summary(downward)[1].edges, ['h:0/1:merge-in']);
});

test('a merge parent awaited by several lanes goes into the lowest one', () => {
  const upward = computeGitGraphLayout([commit('t0', 'h'), commit('t1', 'h'), commit('m', 'y', 'h')], 'date');
  assert.deepEqual(summary(upward)[2].edges, ['y:2/2:same-lane', 'h:0/0:branch-out']);
  const downward = computeGitGraphLayout([commit('t0', 'x0'), commit('t1', 'h'), commit('x0', 'h'), commit('m', 'y', 'h')], 'date');
  assert.deepEqual(summary(downward)[3].edges, ['y:2/2:same-lane', 'h:0/0:branch-out']);
});

test('a lane freed by a root commit is taken again, the lowest free one first', () => {
  const rows = computeGitGraphLayout([commit('A', 'a2'), commit('B', 'b2'), commit('C', 'c2'), commit('c2'), commit('a2'), commit('b2'), commit('D', 'd2'), commit('E', 'e2'), commit('F', 'f2')], 'date');
  assert.deepEqual(lanes(rows), { A: 0, B: 1, C: 2, c2: 2, a2: 0, b2: 1, D: 0, E: 1, F: 2 });
});

test('colours cycle through the palette, 12 by default and when the size given is not usable', () => {
  const tips = Array.from({ length: 13 }, (_, i) => commit(`t${i}`, `p${i}`));
  const colors = (options) => computeGitGraphLayout(tips, 'date', options).map((r) => r.colorIndex);
  assert.deepEqual(colors(), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0]);
  for (const paletteSize of [0, -3, NaN, undefined]) assert.deepEqual(colors({ paletteSize }), colors());
  assert.deepEqual(colors({ paletteSize: 3 }).slice(0, 7), [0, 1, 2, 0, 1, 2, 0]);
});

test('firstParentOnly ignores every parent after the first', () => {
  const commits = [commit('m', 'a', 'b'), commit('a', 'r'), commit('r')];
  assert.deepEqual(summary(computeGitGraphLayout(commits, 'date', { firstParentOnly: true })), [
    { hash: 'm', lane: 0, color: 0, edges: ['a:0/0:same-lane'] },
    { hash: 'a', lane: 0, color: 0, edges: ['r:0/0:same-lane'] },
    { hash: 'r', lane: 0, color: 0, edges: [] },
  ]);
});

test('odd input is read as far as it goes: a missing list, empty entries, numbers and holes in parents', () => {
  assert.deepEqual(computeGitGraphLayout(null, 'date'), []);
  assert.deepEqual(computeGitGraphLayout(undefined), []);
  const rows = computeGitGraphLayout([null, { hash: 7, parents: [null, 'p'] }, { hash: null, parents: 'nope' }, { parents: [] }], 'date');
  assert.deepEqual(
    rows.map((r) => r.hash),
    ['', '7', '', ''],
  );
  assert.deepEqual(
    rows[1].edges.map((e) => e.parentHash),
    ['', 'p'],
  );
  assert.deepEqual(rows[2].edges, []);
});

test('the state for the next call is on the array but not among its entries', () => {
  const rows = computeGitGraphLayout([commit('m', 'a', 'b'), commit('a')], 'date');
  assert.equal(Object.keys(rows).includes('state'), false);
  assert.equal(JSON.stringify(rows).includes('activeLanes'), false);
  assert.deepEqual([...rows.state.activeLanes.keys()], [1]);
  assert.deepEqual(rows.state.freeLanes, [0]);
  assert.deepEqual([...rows.state.awaited.keys()], ['b']);
  assert.equal(rows.state.nextNewLane, 2);
  assert.equal(rows.state.colorCounter, 2);
});

test("a second page laid out from the first one's state gives the rows of laying out both at once", () => {
  const all = [commit('m1', 'a', 'h'), commit('t', 'b'), commit('a', 'h'), commit('b', 'c'), commit('c', 'h'), commit('h', 'r'), commit('r')];
  const whole = computeGitGraphLayout(all, 'date');
  for (let cut = 1; cut < all.length; cut++) {
    const first = computeGitGraphLayout(all.slice(0, cut), 'date');
    const before = structuredClone(first.state);
    const second = computeGitGraphLayout(all.slice(cut), 'date', { priorState: first.state });
    assert.deepEqual(summary([...first, ...second]), summary(whole), `cut after ${cut}`);
    assert.deepEqual(first.state.freeLanes, before.freeLanes, "the first page's state is left as it was");
    assert.equal(first.state.nextNewLane, before.nextNewLane);
  }
});

test('a convergence on the second page corrects the edges of the first page in place', () => {
  const first = computeGitGraphLayout([commit('t0', 'h'), commit('t1', 'h')], 'date');
  const edge = first[1].edges[0];
  assert.deepEqual([edge.toLane, edge.style], [1, 'same-lane']);
  computeGitGraphLayout([commit('h')], 'date', { priorState: first.state });
  assert.deepEqual([edge.toLane, edge.style], [0, 'merge-in']);
});

test('a saved state that awaits a commit in a lane that is not active is refused', () => {
  const priorState = { activeLanes: new Map(), awaited: new Map([['a', new Set([3])]]), freeLanes: [], nextNewLane: 4, colorCounter: 0 };
  assert.throws(() => computeGitGraphLayout([commit('a')], 'date', { priorState }), /^Error: Lane 3 is not active$/);
});
