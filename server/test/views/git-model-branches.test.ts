// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Answers of the Git Graph's pure models that no view reaches: lines that turn left, lanes off the drawing, and values
// that are not there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LayoutEdge, LayoutRow } from '@axiboard/shared/git-graph-layout';
import { GLOBAL_CHOICES } from '@axiboard/shared/git-graph-settings-fields';
import { graphCells } from '../../src/views/git/graph-chars';
import { globalFields, repoPatch } from '../../src/views/git/settings-model';

const edge = (viaLane: number, toLane = viaLane): LayoutEdge => ({ parentHash: 'p', viaLane, toLane, style: 'branch-out' });

const row = (hash: string, lane: number, edges: LayoutEdge[] = []): LayoutRow => ({ hash, lane, colorIndex: lane, edges, row: 0 });

const drawn = (rows: LayoutRow[]): string[] => graphCells(rows).map((cells) => cells.map((cell) => cell.char).join(''));

test('a line turns to the left, from a commit into a lane and from a lane into the parent', () => {
  assert.deepEqual(drawn([row('c', 1, [edge(0)]), row('p', 0)]), ['╭─●', '●  ']);
  assert.deepEqual(drawn([row('c', 0, [edge(0, 1)]), row('p', 1)]), ['●  ', '╰─●']);
});

test('what falls outside the drawing is left out', () => {
  assert.deepEqual(drawn([row('c', 0, [edge(-1)])]), ['●']);
});

test("a parent row that says no colour leaves the line the child's", () => {
  const parent = row('p', 1);
  Reflect.deleteProperty(parent, 'colorIndex');
  const cells = graphCells([row('c', 0, [edge(1)]), parent]);
  assert.deepEqual(cells[0]?.[2], { char: '╮', color: 0 });
});

test('the avatars of a repository go back to the global preference', () => {
  assert.deepEqual(repoPatch({ fetchAvatars: true }, { fetchAvatars: 'inherit' }), { fetchAvatars: null });
});

test('a choice with nothing to choose from is empty', (t) => {
  GLOBAL_CHOICES.push(['emptied', 'Emptied', []]);
  t.after(() => {
    GLOBAL_CHOICES.pop();
  });
  const field = globalFields({}).find((one) => one.id === 'emptied');
  assert.deepEqual(field, { kind: 'choice', id: 'emptied', label: 'Emptied', value: '', choices: [] });
});
