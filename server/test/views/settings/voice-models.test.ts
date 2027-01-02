// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice › Commands, the switches of Without asking, and who may think about the tasks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LocalModelState } from '../../../../src/common/ipc/local-model-api';
import type { SettingRow } from '../../../src/views/settings/rows';
import { thinkerRows } from '../../../src/views/settings/thinkers';
import { modelRows } from '../../../src/views/settings/voice-models';
import { voiceRows } from '../../../src/views/settings/voice-rows';
import { createFakeLink } from '../../support/fake-link';
import { engine, model, modelState, press, rowOf, speech } from './voice-fixtures';

const answers = (computer: Record<string, unknown> = {}) => createFakeLink({ 'set-global-settings': { ok: true, settings: {} } }, { computer: { 'download-local-model': undefined, 'cancel-local-model-download': undefined, ...computer } });

const offered = async (state: LocalModelState, name: string): Promise<string[]> => {
  const row = rowOf(modelRows(state), `model:${name}`);
  if (!row.press) return [];
  return ((await press(row, answers(), null)).shown[0]?.choices ?? []).map(({ title }) => title);
};

const OFFERED = model('large', { isInstalled: false, about: 'Slower, and better.' });

test('none until they are read', () => {
  assert.deepEqual(modelRows(undefined), []);
  assert.deepEqual(modelRows(null), []);
});

test('a model says how large it is, whether it is used and where its files are', () => {
  const small = model('small', { files: [{ path: '/usr/share/ollama/blobs/sha256-1', bytes: 3e9 }] });
  const rows = modelRows(modelState({ models: [small, OFFERED] }));
  assert.equal(rowOf(rows, 'model:small').value, '3 GB on the computer’s disk · In use');
  assert.equal(rowOf(rows, 'model:small').help, '3 GB  /usr/share/ollama/blobs/sha256-1');
  assert.equal(rowOf(rows, 'model:large').value, 'About 3 GB to download');
  assert.equal(rowOf(rows, 'model:large').help, 'Slower, and better.');
  // Chosen and not there yet: it is not "In use".
  assert.equal(rowOf(modelRows(modelState({ chosen: 'large', models: [OFFERED] })), 'model:large').value, 'About 3 GB to download');
});

test('what Enter offers follows what the computer has', async () => {
  const state = modelState({ models: [model('small'), model('other'), OFFERED] });
  assert.deepEqual(await offered(state, 'small'), ['Use none']);
  assert.deepEqual(await offered(state, 'other'), ['Use']);
  assert.deepEqual(await offered(state, 'large'), ['Download']);
  assert.deepEqual(await offered({ ...state, chosen: 'large' }, 'large'), ['Download', 'Use none']);
  const coming = { ...state, download: { name: 'large', done: 1e9, total: 3e9 } };
  assert.deepEqual(await offered(coming, 'large'), ['Cancel the download']);
  // One download at a time, and none while Ollama does not answer.
  const second = model('huge', { isInstalled: false });
  assert.deepEqual(await offered({ ...coming, models: [second] }, 'huge'), []);
  assert.deepEqual(await offered({ ...state, isRunning: false }, 'large'), []);
  assert.equal(rowOf(modelRows({ ...state, isRunning: false }), 'model:large').kind, 'info');
});

test('Enter downloads, cancels, and saves the model that is used', async () => {
  const link = answers();
  const state = modelState({ models: [model('small'), model('other'), OFFERED] });
  const row = (name: string, more: Partial<LocalModelState> = {}) => rowOf(modelRows({ ...state, ...more }), `model:${name}`);
  assert.equal((await press(row('large'), link, 'download')).note, null);
  assert.equal((await press(row('large', { download: { name: 'large', done: 0, total: 0 } }), link, 'cancel')).note, null);
  assert.deepEqual((await press(row('other'), link, 'use')).note, { saved: true });
  assert.deepEqual((await press(row('small'), link, 'none')).note, { saved: true });
  await press(row('small'), link, null);
  assert.deepEqual(
    link.calls.map(({ method, params }) => [method, ...params]),
    [['download-local-model', 'large'], ['cancel-local-model-download'], ['set-global-settings', { voiceModel: 'other' }], ['set-global-settings', { voiceModel: '' }]],
  );
});

test('why the model does not serve stands first, and Enter reads it again', async () => {
  const off = rowOf(modelRows(modelState({ isRunning: false })), 'model:problem');
  assert.match(off.value, /Ollama does not answer/);
  assert.match(off.help, /ollama\.com\/download/);
  assert.equal((await press(off, answers())).note, null);
  const broken = rowOf(modelRows(modelState({ problem: 'It cannot call tools' })), 'model:problem');
  assert.equal(broken.help, 'The computer says: It cannot call tools');
});

test('a try is offered when the chosen model can be asked', () => {
  const has = (more: Partial<LocalModelState>) => modelRows(modelState(more)).some(({ id }) => id === 'model:try');
  assert.equal(has({}), true);
  assert.deepEqual([has({ isRunning: false }), has({ chosen: '' }), has({ problem: 'No.' }), has({ download: { name: 'x', done: 0, total: 0 } })], [false, false, false, false]);
});

test('a try says what was understood, or why not', async () => {
  const row = rowOf(modelRows(modelState()), 'model:try');
  const understood = await press(row, answers({ 'try-local-model': { ok: true, said: 'Open the settings', ms: 1200 } }));
  assert.equal(understood.note, null);
  assert.deepEqual(understood.notices, ['The first time it takes longer: the model is read into the memory…', 'It understood “Open the settings” in 1.2 s. Nothing was done.']);
  assert.deepEqual((await press(row, answers({ 'try-local-model': { ok: false, said: 'x', error: 'It did not understand.' } }))).note, { error: 'It did not understand.' });
  assert.equal((await press(row, answers({ 'try-local-model': null }))).note, null);
});

const toggle = (id: string, value: string): SettingRow => ({ id, tab: 'voice', section: 'Without asking', title: id, help: '', value, kind: 'switch' });
const language: SettingRow = { id: 'voiceLanguage', tab: 'voice', section: 'Engine', title: 'Language', help: '', value: 'Automatic', kind: 'choice' };

const ids = (rows: readonly SettingRow[]) => rows.map(({ id }) => id);

test('the tab is in the desktop’s order: engines, language, models, what is done without asking', () => {
  const rows = voiceRows([language, toggle('voiceMayWrite', 'On'), toggle('voiceMayStop', 'Off')], { speech: speech([engine()]), localModel: modelState({ chosen: '' }) });
  assert.deepEqual(ids(rows), ['engine:one', 'voiceLanguage', 'model:small', 'voice:allow-all', 'voice:always-ask', 'voiceMayWrite', 'voiceMayStop']);
  assert.deepEqual(ids(voiceRows([], {})), []);
  assert.deepEqual(ids(voiceRows([toggle('voiceMayWrite', 'On')], {})), ['voice:always-ask', 'voiceMayWrite']);
  assert.deepEqual(ids(voiceRows([toggle('voiceMayWrite', 'Off')], {})), ['voice:allow-all', 'voiceMayWrite']);
});

test('all of it is turned on after a yes, and off at once', async () => {
  const link = answers();
  const rows = voiceRows([toggle('voiceMayWrite', 'On'), toggle('voiceMayStop', 'Off')], {});
  assert.equal((await press(rowOf(rows, 'voice:allow-all'), link, false)).note, null);
  assert.deepEqual(link.calls, []);
  assert.deepEqual((await press(rowOf(rows, 'voice:allow-all'), link, true)).note, { saved: true });
  const off = await press(rowOf(rows, 'voice:always-ask'), link);
  assert.deepEqual([off.note, off.shown], [{ saved: true }, []]);
  assert.deepEqual(link.callsOf('set-global-settings'), [[{ voiceMayWrite: true, voiceMayStop: true }], [{ voiceMayWrite: false, voiceMayStop: false }]]);
});

test('a yes to a CLI is taken back after a question', async () => {
  assert.deepEqual(thinkerRows(undefined), []);
  const [row] = thinkerRows([{ provider: 'codex', label: 'Codex' }]);
  assert.ok(row);
  assert.deepEqual([row.title, row.value, row.section], ['Codex', 'Stop allowing', 'Allowed to think about your tasks']);
  const link = answers({ 'disallow-voice-thinker': undefined });
  assert.equal((await press(row, link, false)).note, null);
  assert.deepEqual(link.calls, []);
  const taken = await press(row, link, true);
  assert.deepEqual([taken.note, taken.notices], [null, ['Codex gets nothing more until you say yes again.']]);
  assert.deepEqual(link.callsOf('disallow-voice-thinker'), [['codex']]);
  const refused = await press(row, answers(), true);
  assert.deepEqual(refused.note, { error: 'Codex still has your yes: it could not be taken back. Try again.' });
});
