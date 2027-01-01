// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cancelInstall, deleteInstaller, insertPrompt, readInstallers, restoreInstallers, runInBackground, runPrompt, saveInstallerSettings, sleep } from '../../../src/views/installers/data';
import { createFakeLink, type Answers, type FakeLink } from '../../support/fake-link';
import { fakeDialogs } from '../support/fakes';

const OK = { ok: true };
const typistOf = (link: FakeLink) => ({ link, dialogs: fakeDialogs() });
const SESSION = { sessionId: 's1', cli: 'terminal' };
const CHANGES = ['run-installer', 'cancel-installer', 'delete-installer', 'restore-default-installers', 'set-installer-settings'] as const;
const answersOf = (answer: unknown): Answers => Object.fromEntries(CHANGES.map((method) => [method, answer]));

test('the list and what changes it', async () => {
  const link = createFakeLink({ 'get-installers': { installers: [] }, ...answersOf(OK) });
  assert.deepEqual(await readInstallers(link), { installers: [] });
  await runInBackground(link, 'a', SESSION);
  await cancelInstall(link, 'a');
  await deleteInstaller(link, 'a');
  await restoreInstallers(link);
  await saveInstallerSettings(link, { confirm: false });
  assert.deepEqual(
    link.calls.map(({ method, params }) => [method, ...params]),
    [['get-installers'], ['run-installer', 'a', { sessionId: 's1', cli: 'claude' }], ['cancel-installer', 'a'], ['delete-installer', 'a'], ['restore-default-installers'], ['set-installer-settings', { confirm: false }]],
  );
});

test('a change that is refused is a rejection', async () => {
  const link = createFakeLink(answersOf({ ok: false, error: 'No.' }));
  for (const change of [runInBackground(link, 'a', SESSION), cancelInstall(link, 'a'), deleteInstaller(link, 'a'), restoreInstallers(link), saveInstallerSettings(link, {})]) await assert.rejects(change, { message: 'No.' });
});

test('Insert pastes the prompt without Enter', async () => {
  const link = createFakeLink({ 'get-installer-prompt': { prompt: 'one\ntwo\n' }, 'get-session-states': [{ sessionId: 's1' }], 'terminal-input': null });
  assert.equal(await insertPrompt(typistOf(link), 'a', { sessionId: 's1', cli: 'codex', label: 'Codex' }), true);
  assert.deepEqual(link.callsOf('get-installer-prompt'), [['a', 'codex']]);
  assert.deepEqual(link.callsOf('terminal-input'), [['s1', '\u001b[200~one\ntwo\u001b[201~']]);
});

test('Run types the prompt, waits, then Enter', async () => {
  const link = createFakeLink({ 'get-installer-prompt': { prompt: 'install it\n' }, 'get-session-states': [{ sessionId: 's1' }], 'terminal-input': null });
  const waits: number[] = [];
  await runPrompt(typistOf(link), 'a', SESSION, (ms) => Promise.resolve(waits.push(ms)));
  assert.deepEqual(link.callsOf('terminal-input'), [
    ['s1', 'install it'],
    ['s1', '\r'],
  ]);
  assert.deepEqual(waits, [80]);
  await runPrompt(typistOf(link), 'a', SESSION);
  assert.equal(link.callsOf('terminal-input').length, 4);
  await sleep(0);
});

test('a session that asks something holds the prompt', async () => {
  const asking = { 'get-installer-prompt': { prompt: 'go' }, 'get-session-states': [{ sessionId: 's1', attention: true }], 'get-confirmations': [], 'get-asked-permission': { callId: 'c', tool: 'Bash', text: 'ls' }, 'read-session-tail': {}, 'terminal-input': null };
  const link = createFakeLink(asking);
  assert.equal(await insertPrompt(typistOf(link), 'a', SESSION), false);
  assert.equal(await runPrompt(typistOf(link), 'a', SESSION), false);
  assert.deepEqual(link.callsOf('terminal-input'), []);
});

test('a prompt that cannot be had is not typed', async () => {
  const link = createFakeLink({ 'get-installer-prompt': { ok: false, error: 'This entry is not in the list any more.' } });
  await assert.rejects(insertPrompt(typistOf(link), 'a', SESSION), { message: 'This entry is not in the list any more.' });
  link.answer('get-installer-prompt', {});
  await assert.rejects(runPrompt(typistOf(link), 'a', SESSION), { message: 'There is no prompt to type.' });
  assert.deepEqual(link.callsOf('terminal-input'), []);
});
