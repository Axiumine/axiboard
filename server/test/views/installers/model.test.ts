// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DeviceInstallerRun } from '@axiboard/shared/remote/dto-installers';
import { categoryChoices, categoryEntries, installerActions, installerDetail, installerRow, narrowedTo, startCategory, widenedTo, type InstallerTarget } from '../../../src/views/installers/model';
import { ALPHA, BETA, DATA } from './fixtures';

const run: DeviceInstallerRun = { status: 'running', cli: 'claude', folder: 'demo', summary: '', startedAt: 1, endedAt: null };
const agent: InstallerTarget = { sessionId: 's1', cli: 'claude', isTerminal: false, isRunning: true, state: 'idle' };

test('the categories, after All, and the entries of those shown', () => {
  assert.deepEqual(
    categoryChoices(DATA.installers, null).map(({ id, title }) => [id, title]),
    [
      ['', 'All'],
      ['Agents', 'Agents'],
      ['Tools', 'Tools'],
    ],
  );
  assert.deepEqual(
    categoryChoices(DATA.installers, ['Agents', 'Tools']).map(({ title }) => title),
    ['All', '2 categories', 'Agents', 'Tools'],
  );
  assert.equal(categoryChoices(DATA.installers, ['Tools']).length, 3);
  assert.deepEqual(categoryEntries(DATA.installers, null), [ALPHA, BETA]);
  assert.deepEqual(categoryEntries(DATA.installers, ['Agents']), [BETA]);
  assert.equal(narrowedTo(DATA.installers, null), null);
  assert.equal(narrowedTo(DATA.installers, ['Gone']), null);
  assert.deepEqual(narrowedTo(DATA.installers, ['Tools', 'Gone']), ['Tools']);
});

test('a new entry starts in the one category shown, and what is saved comes into sight', () => {
  assert.deepEqual([startCategory(null), startCategory(['Tools']), startCategory(['Agents', 'Tools'])], ['', 'Tools', '']);
  assert.equal(widenedTo(DATA.installers, null, 'Tools'), null);
  // Spelled as the category that is there, which the list shows already.
  assert.equal(widenedTo(DATA.installers, ['Tools'], ' tools '), null);
  assert.deepEqual(widenedTo(DATA.installers, ['Tools'], 'agents'), ['Tools', 'Agents']);
  assert.deepEqual(widenedTo(DATA.installers, ['Tools'], 'Brand  new'), ['Tools', 'Brand new']);
});

test('a row of the list, and an entry open', () => {
  assert.deepEqual(installerRow(ALPHA, run), { title: 'Alpha', detail: 'ann · Tools · Installing…' });
  assert.deepEqual(installerRow(BETA, undefined), { title: 'Beta', detail: 'bob · Agents' });
  assert.deepEqual(installerDetail(ALPHA, undefined), ['Does things.', 'Tools · https://example.org/a']);
  assert.deepEqual(installerDetail(ALPHA, run), ['Does things.', 'Tools · https://example.org/a', 'Installing']);
});

const labels = (actions: ReturnType<typeof installerActions>): string[] => actions.map(({ label }) => label);
const reasons = (target: InstallerTarget) => installerActions(undefined, target).map(({ disabled }) => disabled);

test('what can be done with an entry', () => {
  assert.deepEqual(labels(installerActions(undefined, agent)), ['Insert', 'Run', 'Run in background', 'Delete']);
  assert.deepEqual(labels(installerActions(run, agent)), ['Insert', 'Run', 'Cancel install', 'Delete']);
  assert.deepEqual(labels(installerActions({ ...run, status: 'installed' }, { ...agent, isTerminal: true })), ['Copy prompt', 'Update in background', 'Delete']);
  assert.deepEqual(reasons(agent), [undefined, undefined, undefined, undefined]);
  assert.equal(reasons({ ...agent, state: 'busy' })[1], 'The CLI is working: insert it, it runs after the current turn.');
  assert.deepEqual(reasons({ ...agent, isRunning: false }).slice(0, 2), ['The session is not running.', 'The session is not running.']);
});
