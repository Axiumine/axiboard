// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Application › Updates: its rows, and what a press sends.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPreferences } from '../../../src/ui/preferences';
import { readVersion } from '../../../src/ui/update';
import { readUpdate, runUpdate, updateRows, type UpdateData } from '../../../src/views/settings/update';
import type { UpdateState } from '../../../src/ui/update';
import { createFakeLink } from '../../support/fake-link';
import { answering } from './fixtures';

const AVAILABLE: UpdateData = { state: { mode: 'auto', phase: 'available', version: '2.0.0' }, version: '1.0.0' };
const NOTES = 'https://github.com/Axiumine/axiboard/releases/tag/v2.0.0';

const of = (state: UpdateState): unknown[] => updateRows({ state, version: '1.0.0' }).map(({ title, kind, action, value }) => [title, kind, action ?? value]);

test('the update is read with the version in use, and not at all from an engine without it', async () => {
  const link = createFakeLink({ 'updater-state': AVAILABLE.state, 'get-app-version': '1.0.0' });
  assert.deepEqual(await readUpdate(link), AVAILABLE);
  assert.equal(await readUpdate(createFakeLink({}, { missing: ['updater-state'] })), null);
  assert.equal(await readVersion(createFakeLink({ 'get-app-version': 7 })), null);
});

test('a version out has its download and its notes, and says how often it looks', () => {
  assert.deepEqual(of(AVAILABLE.state), [
    ['Version', 'info', 'v1.0.0 — v2.0.0 available'],
    ['Download', 'action', 'download'],
    ['Release notes', 'open', NOTES],
  ]);
  const [version] = updateRows(AVAILABLE);
  assert.match(version?.help ?? '', /after the start and every four hours/);
});

test('a copy that cannot install looks when asked and gives the command, with nothing to download', () => {
  assert.deepEqual(of({ mode: 'manual', phase: 'available', version: '2.0.0', details: 'sudo apt install ./it.deb' }), [
    ['Version', 'info', 'v1.0.0 — v2.0.0 available'],
    ['Copy the command', 'info', 'sudo apt install ./it.deb'],
    ['Release notes', 'open', NOTES],
    ['Download page', 'info', 'https://github.com/Axiumine/axiboard/releases/latest'],
  ]);
  assert.deepEqual(of({ mode: 'manual', phase: 'current' }), [
    ['Version', 'info', 'v1.0.0 — up to date'],
    ['Check for Updates', 'action', 'check'],
    ['Download page', 'info', 'https://github.com/Axiumine/axiboard/releases/latest'],
  ]);
  // A version is out but the engine said no command: no row without one.
  assert.ok(!of({ mode: 'manual', phase: 'available', version: '2.0.0' }).some((one) => String(one).includes('Copy the command')));
});

test('a ready version restarts, one being installed has no notes, and a copy that does not update says nothing of when', () => {
  assert.deepEqual(of({ mode: 'auto', phase: 'ready', version: '2.0.0' }), [
    ['Version', 'info', 'v1.0.0 — v2.0.0 ready, restart to update'],
    ['Restart to Update', 'action', 'install'],
    ['Release notes', 'open', NOTES],
  ]);
  assert.deepEqual(of({ mode: 'auto', phase: 'installing', version: '2.0.0' }), [['Version', 'info', 'v1.0.0 — installing v2.0.0…']]);
  assert.deepEqual(of({ mode: 'auto', phase: 'failed', version: '2.0.0', problem: 'No.' }), [
    ['Version', 'info', 'v1.0.0 — update failed. No.'],
    ['Check for Updates', 'action', 'check'],
    ['Download page', 'info', 'https://github.com/Axiumine/axiboard/releases/latest'],
  ]);
  const [off] = updateRows({ state: { mode: 'off', phase: 'idle' }, version: null });
  assert.deepEqual([off?.value, off?.help], ['v? — this copy does not update itself', '']);
});

test('a download can be given up, while it is downloaded and while it is checked', () => {
  assert.deepEqual(of({ mode: 'auto', phase: 'downloading', version: '2.0.0', percent: 40 }), [
    ['Version', 'info', 'v1.0.0 — downloading v2.0.0, 40%'],
    ['Stop the download', 'action', ''],
    ['Release notes', 'open', NOTES],
  ]);
  assert.deepEqual(of({ mode: 'auto', phase: 'downloading', version: '2.0.0', percent: 100, step: 'checking' }), [
    ['Version', 'info', 'v1.0.0 — v2.0.0 downloaded, checking where it comes from…'],
    ['Stop the download', 'action', ''],
    ['Release notes', 'open', NOTES],
  ]);
  // The question of the restart waits: nothing is installed yet.
  assert.deepEqual(of({ mode: 'auto', phase: 'installing', version: '2.0.0', step: 'asking' }), [['Version', 'info', 'v1.0.0 — v2.0.0 waits for your answer']]);
  const [version] = updateRows({ state: { mode: 'auto', phase: 'installing', version: '2.0.0', step: 'asking' }, version: null });
  assert.equal(version?.value, 'v? — v2.0.0 waits for your answer');
});

test('stopping the download asks the engine, and says that it stopped', async () => {
  const stops: string[] = [];
  const press = updateRows({ state: { mode: 'auto', phase: 'downloading', version: '2.0.0' }, version: '1.0.0' }).find(({ id }) => id === 'update-stop')?.press;
  assert.ok(press);
  const { dialogs, notices } = answering();
  const link = Object.assign(createFakeLink(), {
    stopUpdate: () => {
      stops.push('stop');
      return Promise.resolve();
    },
  });
  const nothing = (): void => undefined;
  const deps = { link, dialogs, navigation: { open: nothing, close: nothing, follow: nothing }, preferences: createPreferences(null), copy: () => true };
  assert.equal(await press(deps), null);
  assert.deepEqual([stops, notices], [['stop'], ['The download was stopped: nothing was installed.']]);
  link.stopUpdate = () => Promise.reject(new Error('Gone.'));
  assert.deepEqual(await press(deps), { error: 'Gone.' });
  // An engine that downloads nothing has nothing to stop.
  assert.equal(await press({ ...deps, link: createFakeLink() }), null);
});

test('a check and a download are sent to the engine', async () => {
  const link = createFakeLink({ 'updater-check': null, 'updater-download': null });
  const { dialogs } = answering();
  assert.deepEqual(await runUpdate('check', link, dialogs), { saved: true });
  assert.deepEqual(await runUpdate('download', link, dialogs), { saved: true });
  assert.deepEqual(
    link.calls.map(({ method }) => method),
    ['updater-check', 'updater-download'],
  );
});

test('a restart asks first: a no leaves no note, a failure says why', async () => {
  const ready = { mode: 'auto', phase: 'ready', version: '2.0.0' };
  const link = createFakeLink({ 'updater-state': ready, 'updater-install': null, 'get-global-settings': { options: { terminalEngine: { engine: 'herdr-core' } } } });
  assert.equal(await runUpdate('install', link, answering(false).dialogs), null);
  assert.deepEqual(link.callsOf('updater-install'), []);
  assert.deepEqual(await runUpdate('install', link, answering(true).dialogs), { saved: true });
  assert.deepEqual(link.callsOf('updater-install'), [[true]]);
  link.answer('updater-state', () => Promise.reject(new Error('Gone.')));
  assert.deepEqual(await runUpdate('install', link, answering(true).dialogs), { error: 'Gone.' });
});
