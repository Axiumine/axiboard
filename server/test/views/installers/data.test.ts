// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answered, cancelInstall, deleteInstaller, insertPrompt, readInstallers, restoreInstallers, runInBackground, runPrompt, saveInstallerSettings, sleep } from '../../../src/views/installers/data';
import { fakeLink } from './fake-link';

const OK = { ok: true };
const SESSION = { sessionId: 's1', cli: 'terminal' };

test('an answer that says it failed is a rejection', () => {
  assert.throws(() => answered({ ok: false, error: 'No.' }, 'Not done'), { message: 'No.' });
  assert.throws(() => answered({ ok: false }, 'Not done'), { message: 'Not done' });
  assert.deepEqual(answered(OK, 'Not done'), OK);
  assert.deepEqual(answered({ error: '' }, 'Not done'), { error: '' });
});

test('the list and what changes it', async () => {
  const { link, calls } = fakeLink({ 'get-installers': { installers: [] }, 'run-installer': OK, 'cancel-installer': OK, 'delete-installer': OK, 'restore-default-installers': OK, 'set-installer-settings': OK });
  assert.deepEqual(await readInstallers(link), { installers: [] });
  await runInBackground(link, 'a', SESSION);
  await cancelInstall(link, 'a');
  await deleteInstaller(link, 'a');
  await restoreInstallers(link);
  await saveInstallerSettings(link, { confirm: false });
  assert.deepEqual(calls, [['get-installers'], ['run-installer', 'a', { sessionId: 's1', cli: 'claude' }], ['cancel-installer', 'a'], ['delete-installer', 'a'], ['restore-default-installers'], ['set-installer-settings', { confirm: false }]]);
});

test('each change that is refused says why', async () => {
  const no = { ok: false };
  const { link } = fakeLink({ 'run-installer': no, 'cancel-installer': no, 'delete-installer': no, 'restore-default-installers': no, 'set-installer-settings': no });
  await assert.rejects(runInBackground(link, 'a', SESSION), { message: 'Not started' });
  await assert.rejects(cancelInstall(link, 'a'), { message: 'Not cancelled' });
  await assert.rejects(deleteInstaller(link, 'a'), { message: 'Not deleted' });
  await assert.rejects(restoreInstallers(link), { message: 'Not restored' });
  await assert.rejects(saveInstallerSettings(link, {}), { message: 'Not saved' });
});

test('Insert pastes the prompt without Enter', async () => {
  const { link, calls } = fakeLink({ 'get-installer-prompt': { prompt: 'one\ntwo\n' } });
  await insertPrompt(link, 'a', { sessionId: 's1', cli: 'codex' });
  assert.deepEqual(calls, [
    ['get-installer-prompt', 'a', 'codex'],
    ['terminal-input', 's1', '\u001b[200~one\ntwo\u001b[201~'],
  ]);
});

test('Run types the prompt, waits, then Enter', async () => {
  const { link, calls } = fakeLink({ 'get-installer-prompt': { prompt: 'install it\n' } });
  const waits: number[] = [];
  await runPrompt(link, 'a', SESSION, async (ms) => waits.push(ms));
  assert.deepEqual(calls.slice(1), [
    ['terminal-input', 's1', 'install it'],
    ['terminal-input', 's1', '\r'],
  ]);
  assert.deepEqual(waits, [80]);
  await runPrompt(link, 'a', SESSION);
  assert.equal(calls.length, 6);
  await sleep(0);
});

test('a prompt that cannot be had is not typed', async () => {
  const { link, calls } = fakeLink({ 'get-installer-prompt': { ok: false, error: 'This entry is not in the list any more.' } });
  await assert.rejects(insertPrompt(link, 'a', SESSION), { message: 'This entry is not in the list any more.' });
  assert.equal(calls.length, 1);
});
