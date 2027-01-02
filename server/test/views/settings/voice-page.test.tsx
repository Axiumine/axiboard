// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice and Who does the work on the test renderer: what is read and when, what follows the events of the
// voice, and why something is not there.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { VIEWS } from '../../../src/views/settings/index';
import { createFakeLink, type Answers, type FakeLink, type FakeLinkOptions } from '../../support/fake-link';
import { renderView, type Rendered } from '../../support/render-view';
import { infoWith } from './fixtures';
import { engine, model, modelState, speech } from './voice-fixtures';

const view = VIEWS.find(({ id }) => id === 'settings.settings') ?? assert.fail('settings.settings');

const FILE = { path: '/data/speech-models/one/encoder.bin', bytes: 600e6 };

/** The settings as a server gives them: with no value of what only a desktop has (src/main/ipc/settings.ts). */
function onAServer() {
  const info = infoWith();
  for (const key of ['voiceDictationButton', 'voiceWriteWhileSpeaking', 'voiceShortcut', 'voiceMicrophone', 'voiceAlwaysListening', 'voiceMayUseScreen']) Reflect.deleteProperty(info.values, key);
  return info;
}

function link(computer: FakeLinkOptions['computer'] = {}, answers: Answers = {}, options: FakeLinkOptions = {}): FakeLink {
  // The channels of the computer and the phone's methods share their names: `answers` says what both give.
  const known: Answers = {
    'get-global-settings': onAServer(),
    'set-global-settings': { ok: true, settings: {} },
    'get-codex-models': [],
    'updater-state': { mode: 'off', phase: 'idle' },
    'get-app-version': '1.0.0',
    'get-speech': speech([engine({ state: 'ready', isUsed: true, files: [FILE] })]),
    'get-local-model': modelState(),
    'use-speech-engine': { error: null },
    ...answers,
  };
  return createFakeLink(known, { ...options, computer });
}

async function open(t: TestContext, fake: FakeLink, tab: string): Promise<Rendered> {
  const screen = await renderView(view, { focusOn: { tab } }, fake, { width: 120, height: 60 });
  t.after(screen.destroy);
  return screen;
}

const shows = async (screen: Rendered, ...texts: string[]): Promise<void> => {
  const frame = await screen.frame();
  for (const text of texts) assert.ok(frame.includes(text), `${text}\n${frame}`);
};

const reads = (fake: FakeLink): number[] => [fake.callsOf('get-speech').length, fake.callsOf('get-local-model').length];

test('the engines and the models are read once their tab is looked at', async (t) => {
  const fake = link();
  const screen = await open(t, fake, 'application');
  await screen.run(() => fake.emit('speech-changed'));
  assert.deepEqual(reads(fake), [0, 0]);
  await screen.press('left', 'left', 'left', 'left');
  await shows(screen, 'Parakeet', 'Try the model');
  assert.deepEqual(reads(fake), [1, 1]);
});

test('Voice has the engines, the language, the models and what is done without asking, and no microphone', async (t) => {
  const screen = await open(t, link(), 'voice');
  await shows(screen, 'Parakeet', 'Language', 'small', 'Try the model', 'Allow all', 'Even when it may not be your wish', '/data/speech-models/one/encoder.bin');
  assert.doesNotMatch(await screen.frame(), /Dictation button|Speak a command|Always listening|Microphone|mouse and the keyboard/);
});

test('all of it is allowed only after a yes of two keys: a letter alone saves nothing', async (t) => {
  const fake = link();
  const screen = await open(t, fake, 'voice');
  await screen.click('Allow all');
  await screen.press('return');
  await shows(screen, 'Allow all of it without asking?');
  await screen.press('y');
  assert.deepEqual(fake.callsOf('set-global-settings'), []);
  await shows(screen, 'Enter allows it');
  await screen.press('return');
  assert.equal(fake.callsOf('set-global-settings').length, 1);
});

test('an engine is chosen with Enter, and the tab reads again', async (t) => {
  const fake = link({ 'get-speech': speech([engine({ state: 'ready' })]) });
  const screen = await open(t, fake, 'voice');
  const [before] = reads(fake);
  await screen.click('Parakeet');
  await screen.press('return');
  await screen.press('return');
  assert.deepEqual(fake.callsOf('use-speech-engine'), [['one']]);
  await shows(screen, '✓ Saved');
  assert.ok((reads(fake)[0] ?? 0) > (before ?? 0));
});

test('what changes elsewhere is read again', async (t) => {
  const fake = link();
  const screen = await open(t, fake, 'voice');
  const [engines, models] = reads(fake);
  assert.ok(engines !== undefined && models !== undefined);
  await screen.run(() => fake.emit('speech-changed'));
  assert.deepEqual(reads(fake), [engines + 1, models]);
  await screen.run(() => fake.emit('global-settings-changed'));
  assert.deepEqual(reads(fake), [engines + 2, models + 1]);
});

test('a download is followed as it is told, without asking Ollama each time', async (t) => {
  const fake = link();
  const screen = await open(t, fake, 'voice');
  const before = reads(fake)[1];
  await screen.run(() => fake.emit('local-model-changed', modelState({ models: [model('small'), model('large', { isInstalled: false })], download: { name: 'large', done: 1e9, total: 3e9 } })));
  await shows(screen, '1 GB of 3 GB');
  // What is no state of the models changes nothing.
  await screen.run(() => fake.emit('local-model-changed', { other: true }));
  await shows(screen, '1 GB of 3 GB');
  assert.equal(reads(fake)[1], before);
});

test('a read that answers after what was told since is dropped', async (t) => {
  const held = Promise.withResolvers<unknown>();
  const fake = link();
  const screen = await open(t, fake, 'voice');
  fake.answer('get-local-model', () => held.promise);
  await screen.run(() => fake.emit('global-settings-changed'));
  await screen.run(() => fake.emit('local-model-changed', modelState({ models: [model('qwen-told')] })));
  await screen.run(() => held.resolve(modelState({ models: [model('qwen-stale')] })));
  await shows(screen, 'qwen-told');
  assert.doesNotMatch(await screen.frame(), /qwen-stale/);
});

test('why the engines or the models were not read is said, and what was read stays', async (t) => {
  const failed = (words: string) => () => Promise.reject(new Error(words));
  const none = await open(t, link({ 'get-speech': failed('No engines.') }), 'voice');
  await shows(none, 'Error: No engines.', 'Language', 'small');
  const fake = link({ 'get-local-model': failed('No models.') });
  const screen = await open(t, fake, 'voice');
  await shows(screen, 'Error: No models.', 'Parakeet');
  fake.answer('get-local-model', modelState());
  await screen.run(() => fake.emit('global-settings-changed'));
  await shows(screen, 'small');
  assert.doesNotMatch(await screen.frame(), /No models/);
  fake.answer('get-local-model', failed('Gone.'));
  await screen.run(() => fake.emit('global-settings-changed'));
  await shows(screen, 'Error: Gone.', 'small');
});

test('a read that fails after a newer one answered says nothing', async (t) => {
  const held = Promise.withResolvers<unknown>();
  const fake = link();
  const screen = await open(t, fake, 'voice');
  fake.answer('get-local-model', () => held.promise);
  await screen.run(() => fake.emit('global-settings-changed'));
  await screen.run(() => fake.emit('local-model-changed', modelState()));
  await screen.run(() => held.reject(new Error('Too late.')));
  assert.doesNotMatch(await screen.frame(), /Too late/);
});

test('CLIs has Reasoning, and the CLIs that may think about the tasks', async (t) => {
  const fake = link({ 'get-voice-thinkers': [{ provider: 'codex', label: 'Codex CLI' }] });
  const screen = await open(t, fake, 'agents');
  await shows(screen, 'Reasoning', 'Reasoning: model', 'Reasoning: effort', 'Codex CLI', 'Stop allowing');
  fake.answer('get-voice-thinkers', []);
  await screen.run(() => fake.emit('voice-thinkers-changed'));
  assert.doesNotMatch(await screen.frame(), /Codex CLI/);
});

/** The names offered for the local model that thinks. */
async function offered(t: TestContext, fake: FakeLink): Promise<string> {
  const screen = await open(t, fake, 'agents');
  await screen.click('Reasoning: model');
  await screen.press('return');
  return screen.frame();
}

const asked = (models: unknown) => link({}, { 'get-local-model': { models } });

test('the model of the local Reasoning is picked among those Ollama has', async (t) => {
  const frame = await offered(t, asked([{ name: 'qwen-here' }, { name: 7 }, 'odd']));
  assert.match(frame, /qwen-here/);
  assert.match(frame, /Write another name/);
});

test('without the names a model is written', async (t) => {
  const refused = link({}, { 'get-local-model': () => Promise.reject(new Error('No.')) });
  const none = [asked(undefined), asked([]), refused, link({}, { 'get-local-model': null }), link({}, {}, { missing: ['get-local-model'] })];
  for (const fake of none) assert.doesNotMatch(await offered(t, fake), /Write another name/);
});
