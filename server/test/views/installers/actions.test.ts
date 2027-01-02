// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setImmediate as settled } from 'node:timers/promises';
import type { DeviceInstallers } from '@axiboard/shared/remote/dto-installers';
import { DEFAULT_TEMPLATE } from '../../../../src/common/installers/prompt';
import { openMenu, openSettings, perform, type EntryJob, type Tools } from '../../../src/views/installers/actions';
import type { SessionRow } from '../../../src/views/installers/session';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { ALPHA, DATA, row } from './fixtures';

const OK = { ok: true };
const ANSWERS = { 'get-installer-prompt': { prompt: 'go' }, 'get-session-states': [{ sessionId: 'live' }], 'terminal-input': null, 'run-installer': OK, 'cancel-installer': OK, 'delete-installer': OK, 'restore-default-installers': OK, 'set-installer-settings': OK };

interface Asked {
  readonly confirm?: boolean[];
  readonly pick?: (string | null)[];
  readonly prompt?: (string | null)[];
}

function tools(link: FakeLink, asked: Asked = {}) {
  const notices: string[] = [];
  const copied: string[] = [];
  const places: string[] = [];
  const confirm = [...(asked.confirm ?? [])];
  const pick = [...(asked.pick ?? [])];
  const prompt = [...(asked.prompt ?? [])];
  const made: Tools = {
    link,
    dialogs: {
      confirm: () => Promise.resolve(confirm.shift() ?? false),
      pick: () => Promise.resolve(pick.shift() ?? null),
      prompt: () => Promise.resolve(prompt.shift() ?? null),
      notice: (text) => notices.push(text),
    },
    navigation: { open: (viewId) => places.push(viewId), close: () => undefined, follow: () => undefined },
    copy: (text) => copied.push(text),
  };
  return { made, notices, places, copied };
}

const job = (session: SessionRow | null, data: DeviceInstallers = DATA): EntryJob => ({ entry: ALPHA, data, session: () => Promise.resolve(session), wait: () => Promise.resolve() });
// The states are read before each typing, to hold what a question of the session would take.
const methods = (link: FakeLink): string[] => link.calls.map(({ method }) => method).filter((method) => method !== 'get-session-states');

test('Insert and Run type in the session and show its terminal; Background does not', async () => {
  const link = createFakeLink(ANSWERS);
  const { made, places } = tools(link, { confirm: [true, true] });
  perform(made, 'insert', job(row()));
  await settled();
  perform(made, 'run', job(row({ projectId: null })));
  await settled();
  perform(made, 'background', job(row()));
  await settled();
  // A message that is sent claims the session's prompt first; one that is only put there does not.
  assert.deepEqual(methods(link), ['get-installer-prompt', 'terminal-input', 'get-installer-prompt', 'claim-prompt', 'terminal-input', 'terminal-input', 'run-installer']);
  assert.deepEqual(places, ['terminal.live', 'terminal.live']);
});

test('what is not confirmed, or has no session, is not done', async () => {
  const link = createFakeLink(ANSWERS);
  const { made } = tools(link);
  perform(made, 'run', job(row()));
  perform(made, 'background', job(row()));
  perform(made, 'insert', job(null));
  perform(made, 'delete', job(null));
  openMenu(made, job(null));
  await settled();
  assert.deepEqual(methods(link), []);
});

test('a session that cannot take it says why', async () => {
  const link = createFakeLink(ANSWERS);
  const { made, notices } = tools(link);
  perform(made, 'insert', job(row({ isTerminal: true })));
  perform(made, 'run', job(row({ isRunning: false })));
  await settled();
  assert.deepEqual(notices, ['A plain terminal takes no prompt.', 'The session is not running.']);
});

test('a session that asks something holds what is typed, and its terminal is not shown', async () => {
  const link = createFakeLink({ ...ANSWERS, 'get-session-states': [{ sessionId: 'live', attention: true }], 'get-confirmations': [], 'get-asked-permission': { callId: 'c', tool: 'Bash', text: 'ls' }, 'read-session-tail': {} });
  const { made, notices, places } = tools(link);
  perform(made, 'insert', job(row()));
  await settled();
  await settled();
  assert.deepEqual(link.callsOf('terminal-input'), []);
  assert.match(notices.join(), /Not sent: Claude is asking/);
  assert.deepEqual(places, []);
});

test('cancel and delete, and what the computer refuses', async () => {
  const link = createFakeLink(ANSWERS);
  const { made, notices } = tools(link, { confirm: [true, true] });
  perform(made, 'cancel', job(null));
  perform(made, 'delete', job(null));
  await settled();
  assert.deepEqual(methods(link), ['cancel-installer', 'delete-installer']);
  link.answer('delete-installer', { ok: false });
  perform(made, 'delete', job(null));
  await settled();
  assert.deepEqual(notices, ['Not deleted: That did not work']);
});

test('the menu does what is picked in the session it asked for', async () => {
  const link = createFakeLink(ANSWERS);
  const { made } = tools(link, { pick: ['insert', null] });
  openMenu(made, job(row()));
  await settled();
  openMenu(made, job(row({ isRunning: false })));
  await settled();
  assert.deepEqual(methods(link), ['get-installer-prompt', 'terminal-input']);
});

test('a setting is picked, then its value', async () => {
  const link = createFakeLink(ANSWERS);
  const { made } = tools(link, { pick: ['scope', 'project', 'scope', null, null, 'unknown'] });
  for (let asked = 0; asked < 4; asked += 1) {
    openSettings(made, DATA);
    await settled();
  }
  assert.deepEqual(link.callsOf('set-installer-settings'), [[{ scope: 'project' }]]);
});

test('the entries of the app are restored after a yes', async () => {
  const link = createFakeLink(ANSWERS);
  const { made } = tools(link, { pick: ['restore', 'restore'], confirm: [false, true] });
  openSettings(made, DATA);
  await settled();
  assert.deepEqual(methods(link), []);
  openSettings(made, DATA);
  await settled();
  assert.deepEqual(methods(link), ['restore-default-installers']);
});

test('the list is exported to the path written, and imported from one', async () => {
  const computer = { 'export-installers': { ok: true, count: 1 }, 'import-installers': { ok: true, added: 2, duplicates: 1, invalid: 0 } };
  const link = createFakeLink(ANSWERS, { computer });
  const { made, notices } = tools(link, { pick: ['export', 'import', 'export', 'import'], prompt: ['/tmp/list.json', ' /tmp/list.json ', '  ', null] });
  for (let asked = 0; asked < 4; asked += 1) {
    openSettings(made, DATA);
    await settled();
  }
  assert.deepEqual(
    link.calls.map(({ method, params }) => [method, ...params]),
    [
      ['export-installers', '/tmp/list.json'],
      ['import-installers', '/tmp/list.json'],
    ],
  );
  assert.deepEqual(notices, ['1 exported.', '2 added, 1 already in the list.']);
});

test('a file that cannot be written or read says why; a cancel says nothing', async () => {
  const computer = { 'export-installers': { ok: false, error: 'You have no installers of your own to export.' }, 'import-installers': { canceled: true } };
  const link = createFakeLink(ANSWERS, { computer });
  const { made, notices } = tools(link, { pick: ['export', 'import'], prompt: ['/tmp/a.json', '/tmp/a.json'] });
  openSettings(made, DATA);
  await settled();
  openSettings(made, DATA);
  await settled();
  assert.deepEqual(notices, ['Not exported: You have no installers of your own to export.']);
});

test('an export replaces a file only after a yes', async (t) => {
  const made = mkdtempSync(path.join(tmpdir(), 'axiboard-export-'));
  t.after(() => rmSync(made, { recursive: true, force: true }));
  const file = path.join(made, 'installers.json');
  writeFileSync(file, 'an earlier export');
  const link = createFakeLink(ANSWERS, { computer: { 'export-installers': { ok: true, count: 1 } } });
  const { made: tool } = tools(link, { pick: ['export', 'export'], prompt: [file, file], confirm: [false, true] });
  openSettings(tool, DATA);
  await settled();
  assert.deepEqual(methods(link), []);
  openSettings(tool, DATA);
  await settled();
  assert.deepEqual(methods(link), ['export-installers']);
});

test('a plain terminal has the prompt copied', async () => {
  const link = createFakeLink(ANSWERS);
  const { made, copied } = tools(link);
  perform(made, 'copy', job(row({ isTerminal: true, cli: 'terminal' })));
  await settled();
  assert.deepEqual(copied, ['go']);
  assert.deepEqual(link.callsOf('get-installer-prompt'), [['a', 'claude']]);
});

test('the install prompt is written the way the user wants, and put back', async () => {
  const link = createFakeLink(ANSWERS);
  const own = { ...DATA, settings: { ...DATA.settings, template: 'Do {{url}}' } };
  const { made, notices } = tools(link, { pick: ['prompt', 'edit', 'prompt', null, 'prompt', 'edit', 'prompt', 'reset', 'prompt', 'reset', 'prompt', 'edit'], prompt: ['', 'no link', `{{url}}${'x'.repeat(8000)}`, 'Get {{url}}', null, DEFAULT_TEMPLATE], confirm: [false, true] });
  for (const data of [DATA, DATA, DATA, own, own, DATA]) {
    openSettings(made, data);
    await settled();
  }
  assert.deepEqual(notices, ['The install prompt is empty: Reset to default to start again.', 'The install prompt needs {{url}}, the link of the tool.', 'Longer than 8000 characters.']);
  assert.deepEqual(link.callsOf('set-installer-settings'), [[{ template: 'Get {{url}}' }], [{ template: null }], [{ template: null }]]);
});
