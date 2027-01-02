// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The local model put together with the voice (src/main/app/voice-model-wiring.ts): what is said goes to an Ollama made
// up by the test, and from there to the tools, the questions and the turns of the app. What the model says is never
// taken for what was done, and it is asked only when no table knows what was said.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { appPageEvent } = require('../testing/app-page-event');
const paths = require('../testing/paths');
const { addSession, createWorld } = require('../testing/manage-app');
const { MODEL, said, startOllama } = require('../testing/ollama-fake');
const { planSaid } = require('../testing/reasoning');
const { createVoiceApp, fakeListening } = require('../testing/voice-app');

const { createRemoteApi } = require(paths.file('remote-api'));

const waitFor = async (isSo) => {
  for (const end = performance.now() + 60_000; !isSo() && performance.now() < end;)
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
};

/** The app with a model: `chats` is what it answers, in order; `terminals`, what the windows say of theirs. */
async function talking(t, chats = [], settings = { voiceModel: MODEL }, terminals = {}) {
  // Of no size: a model that has no room in the memory of this computer is not read ahead.
  const ollama = await startOllama(t, [{ name: MODEL, size: 1 }]);
  if (chats.length > 0) ollama.chats = [...chats];
  const world = Object.assign(createWorld({ permissionMode: null }), { place: { view: 'project', projectId: 'app' } });
  const { listening } = fakeListening(settings);
  const windows = {
    createPageWindow: () => {
      throw new Error('no window here');
    },
    toolWindowSettings: () => ({}),
  };
  const app = createVoiceApp({ world, listening: { ...listening, ...terminals, env: { OLLAMA_HOST: ollama.address } }, windows });
  const { immediate } = app.voice;
  return { ...app, world, ollama, settings, immediate, say: (text) => immediate.said(text, Date.now(), 'hand'), turn: () => immediate.turns().at(-1), asked: () => ollama.asked('/api/chat') };
}

test('what no table knows goes to the model, whose action asks the user as any other', async (t) => {
  const app = await talking(t, [said({ calls: [['start_session', { project: 'App', prompt: 'Fix the login' }]] })]);
  await app.say('fai sistemare il login a qualcuno in app');
  assert.deepEqual([app.turn().state, app.launches], ['asks', []]);
  const [question] = app.confirmations.list();
  app.confirmations.answer(question.id, true);
  await waitFor(() => app.launches.length > 0 && app.turn().state === 'done');
  assert.deepEqual([app.launches.map(({ spec }) => spec.initialPrompt), app.turn().state], [['Task:\nFix the login'], 'done']);
  assert.deepEqual(
    app.asked()[0].messages.map(({ role }) => role),
    ['system', 'user'],
  );
});

test('after it read what others wrote, a task goes to the board for a plan that only a click approves', async (t) => {
  const plan = JSON.stringify(planSaid());
  for (const [reads, how] of [
    [true, 'click'],
    [false, 'voice-or-click'],
  ]) {
    const app = await talking(t, [...(reads ? [said({ calls: [['search_messages', { query: 'oak' }]] })] : []), said({ texts: ['Nessuno.'] }), said({ texts: [plan] })]);
    await app.say('chi parla di oak?');
    await waitFor(() => app.turn().state === 'done');
    await app.say('Aiutami a ragionare su come aggiungere i test');
    await waitFor(() => app.voice.plans.current() !== null);
    assert.equal(app.voice.plans.current()?.answers, how);
    app.voice.plans.stop();
  }
});

test('what a table knows never reaches it, and with no model chosen nothing does', async (t) => {
  const app = await talking(t);
  await app.say('nuova sessione');
  assert.deepEqual([app.launches.length, app.ollama.seen], [1, []]);
  const none = await talking(t, [], { voiceModel: '' });
  await none.say('fai sistemare il login a qualcuno');
  assert.deepEqual([none.turn().state, none.ollama.seen], ['unknown', []]);
});

test("a model of Ollama's cloud is refused, and gets not a word", async (t) => {
  const app = await talking(t, [], { voiceModel: 'qwen3.5:cloud' });
  await app.say('fai sistemare il login a qualcuno');
  assert.deepEqual([app.turn().state, app.asked()], ['failed', []]);
  assert.match(app.turn().outcome, /runs on a server/);
  assert.doesNotMatch(JSON.stringify(app.ollama.seen), /login/);
});

test('one of several is chosen in the list, and the model goes on with it', async (t) => {
  const app = await talking(t, [said({ calls: [['send_to_session', { session: 'Login', text: 'Go on' }]] })]);
  for (const id of ['one', 'two']) addSession(app.world, id, { title: 'Login', live: {} });
  await app.say('fai andare avanti il login');
  const { id, card, state } = app.turn();
  assert.deepEqual(
    [state, card.isChoice, card.rows.map(({ text, name }) => [text, name])],
    [
      'asks',
      true,
      [
        ['', 'Login'],
        ['', 'Login'],
      ],
    ],
  );
  await app.immediate.pick(id, 2);
  const [question] = app.confirmations.list();
  app.confirmations.answer(question.id, true);
  await waitFor(() => app.sent.length > 0);
  assert.deepEqual(app.sent, [['two', 'Go on']]);
});

test('no message goes to a terminal whose window does not say that its prompt is empty', async (t) => {
  const looks = [];
  const inTerminal = async ({ how, sessionId, cli }) => {
    looks.push([how, sessionId, cli]);
    return { ok: false, error: 'none' };
  };
  const app = await talking(t, [said({ calls: [['send_to_session', { session: 'Parser', text: 'Go on' }]] }), said({ texts: ['Done.'] })], { voiceModel: MODEL }, { inTerminal, sessionOf: () => ({ cliHarness: 'codex' }) });
  addSession(app.world, 'one', { title: 'Parser', live: {} });
  await app.say('fai andare avanti il parser');
  assert.match(app.turn().outcome, /shows a menu/);
  assert.deepEqual([looks, app.confirmations.list(), app.sent], [[['look', 'one', 'codex']], [], []]);
});

test('"stop" is for the model that is at work, and what is said next takes its place', async (t) => {
  const app = await talking(t, [() => {}]);
  for (const next of ['stop', 'annulla', 'nuova sessione']) {
    const first = app.say('fai sistemare il login a qualcuno');
    await waitFor(() => app.asked().length > 0);
    const { id } = app.turn();
    await app.say(next);
    await first;
    const turn = app.immediate.turns().find((one) => one.id === id);
    assert.deepEqual([turn.state, turn.outcome], ['done', 'Stopped: nothing more was done.'], next);
    app.ollama.seen = [];
  }
  await app.say('stop');
  assert.deepEqual([app.turn().state, app.turn().outcome, app.asked()], ['unknown', 'There is nothing to stop. Nothing was done.', []], 'no command for the model, which could stop a session');
});

test('the model is read when the window of the voice opens, before anything is said', async (t) => {
  const app = await talking(t);
  assert.throws(() => app.handlers.get('open-voice-window')(appPageEvent()), /no window here/);
  assert.deepEqual(app.ollama.seen, []);
  await app.voice.model.warm({ system: 'S', tools: [] });
  assert.equal(app.asked().length, 1);
});

test('the page of the settings reads, downloads and tries a model; nobody else does', async (t) => {
  const app = await talking(t, [said({ calls: [['run_app_command', { command: 'settings' }]] })]);
  const call = (channel, event, ...args) => app.handlers.get(channel)(event, ...args);
  for (const channel of ['get-local-model', 'try-local-model', 'download-local-model', 'cancel-local-model-download', 'stop-voice-thinking']) assert.ok(!(await call(channel, null, MODEL)), channel);
  assert.deepEqual(app.ollama.seen, []);
  assert.equal((await call('get-local-model', appPageEvent())).problem, null);
  const tried = await call('try-local-model', appPageEvent());
  assert.deepEqual([tried.ok, app.asked()[0].messages.map(({ role }) => role), app.immediate.turns(), app.launches], [true, ['system', 'user'], [], []]);
  app.ollama.models = [];
  await call('download-local-model', appPageEvent(), 7);
  await call('download-local-model', appPageEvent(), MODEL);
  await call('cancel-local-model-download', appPageEvent());
  assert.deepEqual([app.ollama.asked('/api/pull').map(({ model }) => model), app.world.shown.at(-1)[0]], [[MODEL], 'local-model-changed']);
});

test('a paired phone reads which models there are, to choose one', async (t) => {
  const { ollama } = await talking(t);
  const phone = async () => (await createRemoteApi({ getHandler: () => null }).call('get-local-model', [], { device: { id: 'phone', name: 'Phone' } })).result;
  const { models, all, ...state } = await phone();
  assert.deepEqual([state, models.map(({ name }) => name)], [{ isRunning: true, problem: null, download: null }, [MODEL]]);
  assert.equal(
    all.every((model) => !('files' in model)),
    true,
  );
  ollama.models = [];
  assert.match((await phone()).problem, /not on this computer/);
});

test('the user stops the model from the page of the voice', async (t) => {
  const app = await talking(t, [() => {}]);
  const first = app.say('fai sistemare il login a qualcuno');
  await waitFor(() => app.asked().length > 0);
  assert.equal(app.turn().isThinking, true);
  await app.handlers.get('stop-voice-thinking')(appPageEvent());
  await first;
  assert.deepEqual([app.turn().isThinking, app.turn().outcome], [false, 'Stopped: nothing more was done.']);
});
