// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DeviceInstaller, DeviceInstallerRun, DeviceInstallers } from '@axiboard/shared/remote/dto-installers';
import { categoryChoices, installerActions, installerDetail, installerRows, type InstallerTarget } from '../../../src/views/installers/model';

const entry: DeviceInstaller = { id: 'a', url: 'https://example.org/a', name: 'Alpha', owner: 'ann', description: 'Does things.', category: 'Tools', origin: 'default' };
const other: DeviceInstaller = { ...entry, id: 'b', name: 'Beta', category: 'Agents' };
const run: DeviceInstallerRun = { status: 'running', cli: 'claude', folder: 'demo', summary: '', startedAt: 1, endedAt: null };
const data: DeviceInstallers = { installers: [entry, other], runs: { a: run }, settings: { confirm: true, scope: 'user', engine: 'session', timeoutMin: 15 }, changedDefaults: 0, clis: ['claude'] };
const agent: InstallerTarget = { sessionId: 's1', cli: 'claude', isTerminal: false, state: 'idle' };

test('the categories, after All', () => {
  assert.deepEqual(
    categoryChoices(data.installers).map(({ id, title }) => [id, title]),
    [
      ['', 'All'],
      ['Agents', 'Agents'],
      ['Tools', 'Tools'],
    ],
  );
});

test('a row per entry shown, with how its run goes', () => {
  assert.deepEqual(installerRows(data, '', ''), [
    { id: 'a', title: 'Alpha', detail: 'ann · Installing…' },
    { id: 'b', title: 'Beta', detail: 'ann' },
  ]);
  assert.deepEqual(installerRows(data, 'beta', 'Tools'), []);
});

test('an entry open', () => {
  assert.deepEqual(installerDetail(entry, undefined), ['Does things.', 'Tools · https://example.org/a']);
  assert.deepEqual(installerDetail(entry, run), ['Does things.', 'Tools · https://example.org/a', 'Installing']);
});

const labels = (actions: ReturnType<typeof installerActions>): string[] => actions.map(({ label }) => label);

test('what can be done with an entry', () => {
  assert.deepEqual(labels(installerActions(undefined, agent)), ['Insert', 'Run', 'Run in background', 'Delete']);
  assert.deepEqual(labels(installerActions(run, agent)), ['Insert', 'Run', 'Cancel install', 'Delete']);
  assert.deepEqual(labels(installerActions({ ...run, status: 'installed' }, { ...agent, isTerminal: true })), ['Update in background', 'Delete']);
  const busy = installerActions(undefined, { ...agent, state: 'busy' })[1];
  assert.equal(busy?.disabled, 'The CLI is working: insert it, it runs after the current turn.');
  assert.equal(installerActions(undefined, agent)[1]?.disabled, undefined);
});
