// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the lists of agents, and the colour each agent is drawn in.
import { catalogSections } from '@axiboard/shared/agents-catalog-list';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { themeOf } from '../../../src/ui/theme';
import { agentColorOf } from '../../../src/views/agents/agent-color';
import { catalogRows, isPassed, usedRows, type Drawer, type Folding } from '../../../src/views/agents/roster';
import { row } from './fixtures';
import { CATALOG, ran } from './library-fixtures';

const folding = (over: Partial<Folding> = {}): Folding => ({ toggled: new Set(), drawers: new Map(), searching: false, ...over });
const AGENTS = [row(), row({ id: 'a2', scheduled: true }), row({ id: 'a3', status: 'archived' })];
const keys = (rows: readonly { key: string }[]): string[] => rows.map((one) => one.key);

test('an agent is drawn in its colour of the desktop, and indigo in the accent of the theme', () => {
  const theme = themeOf('axiboard');
  assert.equal(agentColorOf(theme, 'blue'), '#4fc3f7');
  assert.equal(agentColorOf(theme, 'indigo'), theme.accent);
});

test('the used ones stand apart from those on a schedule, and the archived ones are closed until asked', () => {
  assert.deepEqual(keys(usedRows(AGENTS, folding())), ['heading:Your agents', 'a1', 'heading:On a schedule', 'a2', ':archived']);
  assert.deepEqual(keys(usedRows(AGENTS, folding({ toggled: new Set([':archived']) }))).at(-1), 'a3');
  assert.equal(keys(usedRows(AGENTS, folding({ searching: true }))).at(-1), 'a3');
  assert.deepEqual(usedRows([], folding()), []);
});

test('the areas of the catalog are closed, the user own agents open, and a search opens all', () => {
  const sections = catalogSections(CATALOG, [row({ firstUsedAt: null })], '');
  assert.deepEqual(keys(catalogRows(sections, folding())), ['area:own', 'a1', 'area:finance', 'area:engineering']);
  assert.deepEqual(keys(catalogRows(sections, folding({ toggled: new Set(['own', 'finance']) }))), ['area:own', 'area:finance', 'catalog:financial-analyst', 'area:engineering']);
  assert.equal(catalogRows(sections, folding({ searching: true })).length, 6);
});

test('an open row shows what is known of its sessions, three of them and the way to the rest', () => {
  const under = (drawer: Drawer): readonly string[] => keys(usedRows([row()], folding({ drawers: new Map([['a1', drawer]]) }))).slice(2);
  assert.deepEqual(under('reading'), ['note:a1']);
  assert.deepEqual(under({ error: 'No database' }), ['note:a1']);
  assert.deepEqual(under({ rows: [], total: 0 }), ['note:a1']);
  assert.deepEqual(under({ rows: [ran()], total: 1 }), ['session:a1:s1']);
  const many = Array.from({ length: 5 }, (_, at) => ran({ sessionId: `s${at}` }));
  assert.deepEqual(under({ rows: many, total: 5 }), ['session:a1:s0', 'session:a1:s1', 'session:a1:s2', 'more:a1']);
});

test('the cursor passes over a heading and a note', () => {
  assert.ok(isPassed({ kind: 'heading', key: 'h', title: 'Your agents' }));
  assert.ok(isPassed({ kind: 'note', key: 'n', text: 'Reading…' }));
  assert.ok(!isPassed({ kind: 'more', key: 'm', agentId: 'a1', total: 4 }));
});
