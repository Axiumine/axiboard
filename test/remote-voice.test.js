// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice and its board for a phone (remote-voice.ts), called as a phone
// calls them: what it sees, what never goes to it, and that all it can do with
// a plan is pause and stop it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { createVoiceApp } = require('../testing/voice-app');

const broadcast = require(paths.file('src/main/broadcast'));
const { createRemoteApi } = require(paths.file('remote-api'));
const { offerVoice } = require(paths.file('remote-voice'));

const DEVICE = { device: { id: 'phone', name: 'Phone' } };
const phoneOf = (getHandler = () => null) => {
  const api = createRemoteApi({ getHandler });
  return {
    api,
    call: async (method, ...params) => {
      const { result, error } = await api.call(method, params, DEVICE);
      return error === undefined ? result : { refused: error };
    },
  };
};

const LOCAL = { provider: 'local', label: 'Local model', model: 'small:4b', effort: '' };
const CLAUDE = { provider: 'claude', label: 'Claude Code', model: 'opus', effort: 'high' };
const step = (change = {}) => ({ id: 's', text: 'Write the tests', marks: [], apps: [], state: 'waiting', isYours: false, isNew: false, note: '', sessions: [], ...change });
const plan = (change = {}) => ({ id: 'p1', revision: 1, hash: 'h', state: 'approved', mode: 'do-it', answers: 'click', expiresAt: 9, whyNoScreen: '', goal: 'Tests for the page', steps: [step()], risks: [], touches: [], alternatives: [], questions: [], added: [], gone: [], ...change });
const board = (change = {}) => ({ request: '', thinking: null, by: CLAUDE, sent: [], problem: null, isInOtherLanguage: false, others: [], plan: plan(), explanation: null, ...change });

/** The voice as the wiring gives it; `is` is what it is at now. */
function setUp(is = {}) {
  const now = { board: null, turns: [], ...is };
  const did = [];
  const told = [];
  let hears = () => {};
  let sink = () => {};
  let allowed = [CLAUDE, { ...CLAUDE, provider: 'codex', label: 'Codex' }];
  offerVoice({
    board: { view: () => now.board },
    turns: () => now.turns,
    plans: {
      current: () => now.board?.plan ?? null,
      pause: () => {
        did.push('pause');
        return now.canPause !== false;
      },
      stop: () => {
        did.push('stop');
        return true;
      },
    },
    onListening: (watcher) => {
      hears = (isHearing) => watcher({ state: { isHearing } });
    },
    addSink: (one) => {
      sink = one;
    },
    thinkers: {
      allowed: () => allowed,
      disallow: (provider) => {
        allowed = allowed.filter((one) => one.provider !== provider);
      },
    },
  });
  const removeSink = broadcast.addSink((channel, args) => {
    if (channel === 'voice-changed') told.push(args);
  });
  return { ...phoneOf(), now, did, told, hears: (isHearing) => hears(isHearing), changed: (channel) => sink(channel, []), removeSink };
}

test('a phone reads which CLIs may think about the tasks, by name alone, and takes a yes back', async () => {
  const { call } = setUp();
  const codex = { provider: 'codex', label: 'Codex' };
  assert.deepEqual(await call('get-voice-thinkers'), [{ provider: 'claude', label: 'Claude Code' }, codex]);
  assert.deepEqual(await call('disallow-voice-thinker', 'claude'), [codex]);
  assert.deepEqual(await call('get-voice-thinkers'), [codex]);
});

test('a phone sees the goal, how far each step is, who thought of it and how much left the computer', async () => {
  const { call } = setUp({ board: board({ sent: ['one', 'two'], plan: plan({ steps: [step({ state: 'done' }), step({ text: 'Read them', isYours: true })] }) }) });
  assert.deepEqual(await call('get-voice'), {
    isListening: false,
    doing: null,
    board: {
      thinking: null,
      by: { label: 'Claude Code', model: 'opus', effort: 'high', isLocal: false },
      sent: 2,
      hasProblem: false,
      plan: {
        id: 'p1',
        state: 'approved',
        goal: 'Tests for the page',
        steps: [
          { text: 'Write the tests', apps: [], state: 'done', isYours: false },
          { text: 'Read them', apps: [], state: 'waiting', isYours: true },
        ],
      },
    },
  });
  const made = await setUp({ board: board({ by: null, plan: null, problem: 'No answer', thinking: { by: LOCAL, at: 'plan', since: 5, asks: false } }) }).call('get-voice');
  assert.deepEqual(made.board, { thinking: { by: { label: 'Local model', model: 'small:4b', effort: '', isLocal: true }, at: 'plan', asks: false }, by: null, sent: 0, hasProblem: true, plan: null });
});

test('nothing of what was said, typed, seen or sent goes to a phone', async () => {
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- a word to look for, not a secret
  const SECRET = 'SECRET';
  const screen = step({ text: `Type ${SECRET} in the field`, apps: ['Notes'], state: 'running', note: SECRET, never: [{ app: 'Notes', why: SECRET }], sessions: [{ details: [{ label: 'Task', value: SECRET }], sessionId: SECRET, state: 'working' }] });
  const { call } = setUp({
    turns: [{ id: 1, said: SECRET, action: SECRET, name: SECRET, outcome: SECRET, state: 'working', card: { title: SECRET, rows: [{ text: SECRET }], isChoice: true } }],
    board: board({
      request: SECRET,
      sent: [SECRET],
      problem: SECRET,
      explanation: { step: 1, source: SECRET, isUi: false },
      windowTitle: SECRET,
      unlockCode: SECRET,
      plan: plan({ hash: SECRET, risks: [SECRET], touches: [SECRET], alternatives: [SECRET], questions: [SECRET], added: [SECRET], gone: [SECRET], picture: SECRET, steps: [screen, step({ note: SECRET, sessions: screen.sessions })] }),
    }),
  });
  const seen = await call('get-voice');
  assert.ok(!JSON.stringify(seen).includes(SECRET), JSON.stringify(seen));
  assert.deepEqual(seen.board.plan.steps[0], { text: null, apps: ['Notes'], state: 'running', isYours: false });
});

test('it says what the voice is at: it hears, a model thinks, something is being done, or nothing', async () => {
  const doing = async (is) => (await setUp(is).call('get-voice')).doing;
  const thinks = (asks) => board({ plan: null, thinking: { by: CLAUDE, at: 'plan', since: 0, asks } });
  assert.equal(await doing({}), null);
  assert.equal(await doing({ turns: [{ state: 'working', isThinking: true }] }), 'thinking');
  assert.equal(await doing({ board: thinks(false) }), 'thinking');
  assert.equal(await doing({ board: thinks(true) }), null, 'it waits for the user, and nobody thinks');
  assert.equal(await doing({ turns: [{ state: 'working' }] }), 'working');
  assert.equal(await doing({ board: board({ plan: plan({ steps: [step({ state: 'running' })] }) }), turns: [{ state: 'done' }] }), 'working');
  assert.equal(await doing({ board: board(), turns: [{ state: 'working' }, { state: 'asks' }] }), null);
  const voice = setUp();
  voice.hears(true);
  assert.deepEqual(await voice.call('get-voice'), { isListening: true, doing: null, board: null });
});

test('the phones are told when there is something else to see, and of nothing more', () => {
  const { now, told, hears, changed, api, removeSink } = setUp();
  hears(true);
  hears(true);
  changed('voice-turns-changed');
  now.turns = [{ state: 'working', isThinking: true }];
  changed('listening-changed');
  assert.equal(told.length, 1);
  changed('voice-turns-changed');
  now.board = board();
  changed('voice-board-changed');
  now.board = board({ request: 'said since' });
  changed('voice-board-changed');
  hears(false);
  removeSink();
  assert.deepEqual(told, [[], [], [], []], 'and the event holds nothing');
  assert.equal(api.forwardsEvent('voice-changed'), true);
  for (const channel of ['voice-board-changed', 'voice-turns-changed', 'listening-changed', 'dictation-event', 'local-model-changed']) assert.equal(api.forwardsEvent(channel), false, channel);
});

test('a phone pauses and stops the plan it shows, while it is being carried out', async () => {
  const { call, did, now } = setUp({ board: board() });
  assert.deepEqual([await call('pause-voice-plan', 'p1'), await call('stop-voice-plan', 'p1'), did], [{ error: null }, { error: null }, ['pause', 'stop']]);
  const { error } = await call('stop-voice-plan', 'another');
  assert.match(error, /not as it was/);
  for (const state of ['proposed', 'done', 'stopped', 'expired', 'withdrawn']) {
    now.board = board({ plan: plan({ state }) });
    assert.deepEqual([await call('stop-voice-plan', 'p1'), await call('pause-voice-plan', 'p1')], [{ error }, { error }], state);
  }
  now.board = null;
  assert.deepEqual(await call('stop-voice-plan', 'p1'), { error });
  now.board = board({ plan: plan({ state: 'paused' }) });
  now.canPause = false;
  assert.deepEqual([await call('pause-voice-plan', 'p1'), did], [{ error }, ['pause', 'stop', 'pause']]);
});

test('a phone that tries to approve, change, answer or go on with a plan is refused, whatever the app has for its own pages', async () => {
  const reached = [];
  const { api, call } = phoneOf((channel) => ({
    fn: (...args) => {
      reached.push([channel, args]);
      return '';
    },
  }));
  setUp({ board: board({ plan: plan({ state: 'proposed' }) }) });
  const exact = { id: 'p1', revision: 1, hash: 'h' };
  const tries = [
    ['approve-voice-plan', exact, 'do-it'],
    ['approve-voice-plan', exact, 'guide'],
    ['voice-plan-in-sight', exact, true],
    ...['resume', 'pause', 'stop', 'try-again', 'explain-all', 'think-again', 'cancel-thinking'].map((act) => ['act-on-voice-plan', { act }]),
    ...['step-done', 'remove-step'].map((act) => ['act-on-voice-plan', { act, plan: { id: 'a', revision: 1, hash: 'h' }, stepId: 'step-1' }]),
    ['act-on-voice-plan', { act: 'change', wanted: 'x' }],
    ['act-on-voice-plan', { act: 'show-where', plan: exact, stepId: 'step-1', app: 'Notes', goesTo: null }],
    ['resume-voice-plan', 'p1'],
    ['get-voice-board'],
    ['get-voice-turns'],
    ['say-to-voice', 'do it', 0],
    ['pick-for-voice', 1, 1],
    ['stop-voice-thinking'],
  ];
  for (const [method, ...params] of tries) assert.deepEqual(await call(method, ...params), { refused: `Not available remotely: ${method}` });
  assert.deepEqual(reached, []);
  assert.deepEqual(
    api.capabilities().filter((method) => /voice/.test(method)),
    ['disallow-voice-thinker', 'get-voice', 'get-voice-thinkers', 'pause-voice-plan', 'stop-voice-plan'],
  );
});

test('in the app: a plan the user approved is paused and stopped from a phone, and one that waits for their yes is not', async (t) => {
  const { voice } = createVoiceApp();
  const { call } = phoneOf();
  t.after(() => {
    voice.plans.stop();
  });
  voice.control.propose({ goal: 'Look at it', steps: [{ text: 'Look', does: ['adds'] }] }, voice.control.startConversation());
  const { plan: shown, by } = (await call('get-voice')).board;
  assert.deepEqual([shown.goal, shown.state, by], ['Look at it', 'proposed', null]);
  assert.match((await call('stop-voice-plan', shown.id)).error, /not as it was/);
  const exact = voice.plans.current();
  voice.plans.inSight(exact, 1, true);
  assert.equal(voice.plans.approve(exact, 'guide'), 'approved');
  assert.equal((await call('get-voice')).board.plan.steps[0].isYours, true);
  assert.deepEqual(await call('pause-voice-plan', shown.id), { error: null });
  assert.deepEqual(await call('stop-voice-plan', shown.id), { error: null });
  assert.equal((await call('get-voice')).board.plan.state, 'stopped');
});
