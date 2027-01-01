// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// render.ts where the history's data lacks something: no dates, no parents, no refs, no lanes for a row, an edge that does not
// say where it bends, an author with no readable name. Every one of them draws something, and never stops the graph.
import { expect, test } from 'vitest';
import type { GgLayoutEntry, GgRow } from './types';
import { gitGraphAvatarHtml, gitGraphBuildLayoutInput, gitGraphEdgePath, gitGraphFormatFullDate, gitGraphMergeSlices, gitGraphNamespaceRows, gitGraphNodeCircle, gitGraphRenderGraphSvg, gitGraphRenderRefPills } from './render';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

wireGitGraph();

const row = (hash: string, over: Record<string, unknown> = {}): GgRow => ({ hash, ...over });
const entry = (over: Record<string, unknown>): GgLayoutEntry => ({ lane: 0, colorIndex: 0, edges: [], ...over });

test('a stash with no hash, message or date goes just above the commit it was taken from, which has only an author date', () => {
  const base = row('base', { authorDate: '2025-01-01T00:00:00Z' });
  const stash = { hash: '', baseCommitHash: 'base', index: 0 };
  Reflect.deleteProperty(stash, 'hash');
  const rows = gitGraphBuildLayoutInput([base], [stash], null, null);
  expect(rows.map((r) => r.hash)).toEqual([undefined, 'base']);
  expect(rows[0]).toMatchObject({ kind: 'stash', shortHash: '', subject: '', stashIndex: 0 });
  expect(rows[1]).toMatchObject({ kind: 'commit' });
});

test('rows of one repository with no parents get none, under its tag', () => {
  expect(gitGraphNamespaceRows([row('a')], 'r0', '/work/shop')).toEqual([{ hash: 'r0:a', parents: [], sha: 'a', repoPath: '/work/shop', repoTag: 'r0' }]);
});

test('no slices merge into no rows', () => {
  expect(gitGraphMergeSlices(null, 'date')).toMatchObject({ rows: [], lists: [], hasMore: false });
});

test('a row with no lanes known and no parents is a plain node; an edge with no bend lane runs to the lane of its parent', () => {
  const rows = [row('a'), row('b')];
  const svg = gitGraphRenderGraphSvg(rows, [entry({ edges: [{ parentHash: 'b', toLane: 1 }] }), entry({ edges: undefined, lane: 1 })]);
  expect(svg).toContain('gg-node-normal');
  expect(svg).not.toContain('gg-node-merge');
  expect(svg.match(/class="gg-edge gg-edge-rounded"/g)).toHaveLength(1);
  const noLanes = gitGraphRenderGraphSvg([row('c')], []);
  expect(noLanes).toContain('gg-node-normal');
});

test('an edge that bends goes by a corner in the angular style and by a curve in the rounded one', () => {
  const route = { via: 24, top: 28, bottom: 140 };
  const from = { x: 8, y: 14 };
  const to = { x: 40, y: 170 };
  const angular = gitGraphEdgePath(from, to, { color: '#fff', style: 'angular' }, route);
  const rounded = gitGraphEdgePath(from, to, { color: '#fff', style: 'rounded' }, route);
  expect(angular).toContain(' L8 21 L24 21 L24 28');
  expect(angular).not.toContain(' C');
  expect(rounded).toContain(' C8 21, 24 21, 24 28');
  expect(gitGraphEdgePath({ x: 24, y: 14 }, { x: 24, y: 170 }, { color: '#fff', style: 'angular' }, route)).toContain('d="M24 14 L24 28 L24 140 L24 170"');
});

test('a node with no kind is a normal one', () => {
  expect(gitGraphNodeCircle(8, 14, '#fff')).toContain('class="gg-node gg-node-normal"');
});

test('a commit with no refs, or refs that have no lists, has no pills', () => {
  expect(gitGraphRenderRefPills(row('a'))).toBe('');
  expect(gitGraphRenderRefPills(row('a', { refs: {} }))).toBe('');
  expect(gitGraphRenderRefPills(row('a', { refs: { heads: ['main'] } }))).toContain('data-gg-ref-name="main"');
  expect(gitGraphRenderRefPills(row('a', { refs: { tags: ['v1'] } }))).toContain('data-gg-kind="tag"');
  expect(gitGraphRenderRefPills(row('a', { refs: { remotes: [{ remote: 'origin', name: 'main' }] } }))).toContain('origin/main');
});

test('an author with no readable name has a question mark for an avatar', () => {
  expect(gitGraphAvatarHtml('   ', null)).toContain('>?</span>');
  expect(gitGraphAvatarHtml(null, undefined)).toContain('>?</span>');
  expect(gitGraphAvatarHtml('ada@example.com', null)).toContain('>A</span>');
});

test("a Mercurial shelve's row keeps the name it is called by", () => {
  const stashes = [{ hash: 's', baseCommitHash: 'base', index: 0, ref: 'default-1', date: '2025-01-02T00:00:00Z' }];
  expect(gitGraphBuildLayoutInput([row('base')], stashes, null, null)[0]).toMatchObject({ kind: 'stash', stashRef: 'default-1' });
});

test('the full date of no date is empty, and null is read as the epoch', () => {
  expect(gitGraphFormatFullDate(undefined)).toBe('');
  expect(gitGraphFormatFullDate(null)).toBe(new Date(0).toString());
});
