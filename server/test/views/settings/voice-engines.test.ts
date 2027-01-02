// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice › Engine: what each speech model says of itself and what Enter does with it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ShownSpeechEngine } from '../../../../src/common/ipc/listening-api';
import { engineRows } from '../../../src/views/settings/voice-engines';
import { createFakeLink } from '../../support/fake-link';
import { engine, press, rowOf, speech } from './voice-fixtures';

const DONE = { error: null };

const answers = (computer: Record<string, unknown> = {}) => createFakeLink({ 'use-speech-engine': DONE }, { computer: { 'download-speech-engine': DONE, 'delete-speech-engine': DONE, 'cancel-speech-download': undefined, ...computer } });

const rowFor = (more: Partial<ShownSpeechEngine>, others: readonly ShownSpeechEngine[] = []) => rowOf(engineRows(speech([engine(more), ...others])), 'engine:one');

/** What the pick of a row offers. */
const offered = async (more: Partial<ShownSpeechEngine>): Promise<string[]> => {
  const { shown } = await press(rowFor(more), answers(), null);
  return (shown[0]?.choices ?? []).map(({ title }) => title);
};

test('none until they are read', () => {
  assert.deepEqual(engineRows(undefined), []);
  assert.deepEqual(engineRows(null), []);
});

test('an engine says where it is, its marks, its licence and every file’s size and path', () => {
  const files = [
    { path: '/data/speech-models/one/encoder.bin', bytes: 600e6 },
    { path: '/data/speech-models/one/words.txt', bytes: 2e6 },
  ];
  const row = rowFor({ state: 'ready', files, isUsed: true, isSuggested: true, isBest: true, note: 'It is fast.' });
  assert.equal(row.value, '740 MB on the computer’s disk · In use · Suggested · Best for this computer');
  assert.deepEqual(row.help.split('\n'), ['It is fast.', 'Made by NVIDIA. Licence: CC-BY 4.0, https://example.org/licence', 'About the model: https://example.org/model', '600 MB  /data/speech-models/one/encoder.bin', '2 MB  /data/speech-models/one/words.txt']);
  // Chosen and not yet there: it is not "In use".
  const stopped = rowFor({ state: 'partial', bytes: 1e8, isUsed: true, error: { code: 'network', message: 'No network.', needed: null, free: null } });
  assert.equal(stopped.value, '100 MB of 740 MB downloaded');
  assert.ok(stopped.help.endsWith('No network.'));
});

test('what can be done with an engine follows where it is', async () => {
  assert.deepEqual(await offered({}), ['Download']);
  assert.deepEqual(await offered({ state: 'partial', bytes: 1e8 }), ['Resume', 'Delete…']);
  for (const state of ['waiting', 'downloading', 'checking'] as const) assert.deepEqual(await offered({ state }), ['Cancel the download']);
  assert.deepEqual(await offered({ state: 'ready' }), ['Use', 'Delete…']);
  assert.deepEqual(await offered({ state: 'ready', isUsed: true }), ['Delete…']);
  const { shown } = await press(rowFor({ state: 'partial', bytes: 1e8 }), answers(), null);
  assert.equal(shown[0]?.choices?.[0]?.detail, '640 MB · CC-BY 4.0');
});

test('one of another app is used where it is, and is never deleted here', async () => {
  const sharedBy = { app: 'FluidVoice', toDownload: 0 };
  assert.deepEqual(await offered({ sharedBy }), ['Use']);
  assert.deepEqual(await offered({ state: 'ready', sharedBy }), ['Use']);
  const used = rowFor({ state: 'ready', sharedBy, isUsed: true, note: 'Said in its state.' });
  assert.equal(used.kind, 'info');
  assert.equal(used.press, undefined);
  assert.ok(used.value.includes('in the folder of FluidVoice') && used.value.includes('Said in its state.'));
  assert.ok(!used.help.includes('Said in its state.'));
});

test('Enter downloads and cancels through the computer’s own channels, and chooses as a phone does', async () => {
  const link = answers();
  assert.equal((await press(rowFor({}), link, 'download')).note, null);
  assert.deepEqual((await press(rowFor({ state: 'ready' }), link, 'use')).note, { saved: true });
  assert.equal((await press(rowFor({ state: 'downloading' }), link, 'cancel')).note, null);
  assert.deepEqual(
    link.calls.map(({ method, params }) => [method, ...params]),
    [
      ['download-speech-engine', 'one'],
      ['use-speech-engine', 'one'],
      ['cancel-speech-download', 'one'],
    ],
  );
  await press(rowFor({}), link, null);
  assert.equal(link.calls.length, 3);
});

test('why it was not done is said', async () => {
  const link = answers({ 'download-speech-engine': { error: 'No room.' } });
  assert.deepEqual((await press(rowFor({}), link, 'download')).note, { error: 'No room.' });
});

test('deleting asks first, and says when no dictation is left', async () => {
  const link = answers();
  const alone = rowFor({ state: 'ready', isUsed: true });
  const kept = await press(alone, link, 'delete', false);
  assert.deepEqual(link.calls, []);
  assert.equal(kept.note, null);
  assert.deepEqual([kept.shown[1]?.title], ['Delete Parakeet from the computer?']);
  assert.deepEqual((await press(alone, link, 'delete', true)).note, null);
  assert.deepEqual(link.callsOf('delete-speech-engine'), [['one']]);
});

const textOf = (asked: object | undefined): unknown => (asked && 'text' in asked ? asked.text : undefined);

test('only the last one in use leaves no dictation behind', async () => {
  const words = async (row: ReturnType<typeof rowFor>) => textOf((await press(row, answers(), 'delete', false)).shown[1]);
  assert.equal(await words(rowFor({ state: 'ready', isUsed: true })), 'It can be downloaded again. Without it there is no dictation.');
  assert.equal(await words(rowFor({ state: 'ready', isUsed: true }, [engine({ id: 'two', state: 'ready' })])), 'It can be downloaded again.');
  assert.equal(await words(rowFor({ state: 'ready' })), 'It can be downloaded again.');
  assert.equal(await words(rowFor({ state: 'partial', bytes: 1e8 }, [engine({ id: 'two', state: 'ready', isUsed: true })])), 'The 100 MB that came are lost, and a download starts from the beginning.');
});

test('why there is no dictation comes first, and the voice detector after the engines', () => {
  const rows = engineRows(speech([engine()], { unavailable: 'This computer has no dictation.', detector: { path: '/data/speech-models/vad.bin', bytes: 1e6 }, prepared: { path: '/cache', bytes: 4e7 } }));
  assert.deepEqual(
    rows.map(({ title }) => title),
    ['Dictation', 'Parakeet', 'Voice detector'],
  );
  assert.equal(rowOf(rows, 'engine:unavailable').value, 'This computer has no dictation.');
  assert.equal(rowOf(rows, 'engine:detector').value, '1 MB  /data/speech-models/vad.bin');
  assert.ok(rowOf(rows, 'engine:detector').help.includes('/data/speech-models/vad.bin'));
});
