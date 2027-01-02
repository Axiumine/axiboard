// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The plan of the voice for a paired device (remote-voice-plan.ts): all of it to
// read, the yes to the text it shows, and its buttons, over the real voice.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { createVoiceApp } = require('../testing/voice-app');

const broadcast = require(paths.file('src/main/broadcast'));
const { createRemoteApi } = require(paths.file('remote-api'));
const { offerPlan } = require(paths.file('src/main/remote-voice-plan'));

const CLAUDE = { provider: 'claude', label: 'Claude Code', model: 'opus', effort: 'high' };
const call = async (method, ...params) => {
  const { result, error } = await createRemoteApi({ getHandler: () => null }).call(method, params, { device: { id: 'phone', name: 'Phone' } });
  return error ?? result;
};

test('a device reads the whole board, each thing by name, and not what left the computer or where a step is', async () => {
  const details = [{ label: 'Project', value: 'App' }];
  const where = { apps: ['Notes'], goesTo: null, whyNot: '', looking: null, waits: '', note: '' };
  const step = { id: 'step-1', text: 'Write “12” in Numbers', marks: ['overwrites'], apps: ['Numbers'], never: [{ app: 'Terminal', why: 'never' }], state: 'waiting', isYours: false, isNew: true, note: 'x', where, sessions: [{ details, sessionId: 's', state: 'busy' }] };
  const plan = { id: 'p', revision: 2, hash: 'h', state: 'proposed', mode: null, answers: 'click', expiresAt: 9, whyNoScreen: '', goal: 'Totals', steps: [step], risks: ['r'], touches: ['t'], alternatives: ['a'], questions: ['q'], added: ['n'], gone: ['g'] };
  const board = { request: 'do the totals', thinking: { by: CLAUDE, at: 'plan', since: 1, asks: false }, by: { ...CLAUDE, provider: 'local' }, sent: ['one', 'two'], problem: null, isInOtherLanguage: false, others: [{ provider: 'codex', label: 'Codex' }], plan, explanation: { step: 1, source: 'because', isUi: false } };
  let view = board;
  offerPlan({ board: { view: () => view }, acts: {}, addSink() {} });
  const without = (all, gone) => Object.fromEntries(Object.entries(all).filter(([name]) => name !== gone));
  assert.deepEqual(await call('get-voice-board'), {
    request: 'do the totals',
    thinking: { by: { label: 'Claude Code', model: 'opus', effort: 'high', isLocal: false }, at: 'plan', asks: false },
    by: { label: 'Claude Code', model: 'opus', effort: 'high', isLocal: true },
    sent: 2,
    problem: null,
    others: [{ provider: 'codex', label: 'Codex' }],
    plan: { ...without(plan, 'answers'), steps: [without(step, 'where')] },
    explanation: { step: 1, source: 'because', isUi: false },
  });
  view = { ...board, thinking: null, by: null, plan: null, explanation: null };
  const none = await call('get-voice-board');
  assert.deepEqual([none.thinking, none.by, none.plan, none.explanation], [null, null, null, null]);
  view = null;
  assert.equal(await call('get-voice-board'), null);
});

test('the devices are told when the board is another, and not of anything else', (t) => {
  let sink = () => {};
  let view = null;
  offerPlan({ board: { view: () => view }, acts: {}, addSink: (one) => (sink = one) });
  const told = [];
  t.after(
    broadcast.addSink((channel) => {
      if (channel === 'voice-changed') told.push(channel);
    }),
  );
  sink('voice-board-changed', []);
  sink('voice-turns-changed', []);
  assert.equal(told.length, 0);
  view = { request: 'x', thinking: null, by: null, sent: [], problem: 'It broke', others: [], plan: null, explanation: null };
  sink('voice-board-changed', []);
  assert.equal(told.length, 1);
});

/** The app with a plan that waits for the yes. */
function proposing(t) {
  const { voice } = createVoiceApp();
  t.after(() => {
    voice.plans.stop();
  });
  voice.control.propose(
    {
      goal: 'Look at it',
      steps: [
        { text: 'Look', does: ['adds'] },
        { text: 'Read', does: ['adds'] },
      ],
    },
    voice.control.startConversation(),
  );
  return voice.plans;
}

test('in the app: a device approves what it read and no other text, changes it and has it go on', async (t) => {
  const plans = proposing(t);
  const exactOf = ({ id, revision, hash }) => ({ id, revision, hash });
  const first = exactOf((await call('get-voice-board')).plan);
  assert.deepEqual(await call('act-on-voice-plan', { act: 'remove-step', plan: first, stepId: 'step-2' }), { error: null });
  assert.deepEqual(await call('approve-voice-plan', first, 'guide'), { error: 'The plan changed meanwhile: read it again.' });
  const second = exactOf((await call('get-voice-board')).plan);
  assert.deepEqual(await call('approve-voice-plan', second, 'guide'), { error: null });
  assert.deepEqual([plans.current().state, plans.current().isFromDevice], ['approved', true]);
  assert.deepEqual([await call('act-on-voice-plan', { act: 'pause' }), await call('act-on-voice-plan', { act: 'resume' })], [{ error: null }, { error: null }]);
  assert.deepEqual(await call('act-on-voice-plan', { act: 'step-done', plan: second, stepId: 'step-1' }), { error: null });
  assert.equal(plans.current().state, 'done');
});

test('what is no act, or no text of a plan, does nothing', async (t) => {
  const plans = proposing(t);
  const exact = (await call('get-voice-board')).plan;
  assert.deepEqual(await call('act-on-voice-plan', { act: 'approve' }), { error: 'It was not done.' });
  for (const [method, ...params] of [
    ['act-on-voice-plan', 'stop'],
    ['approve-voice-plan', { id: exact.id }, 'do-it'],
    ['approve-voice-plan', { id: exact.id, revision: exact.revision, hash: exact.hash }, 'now'],
  ])
    assert.match(await call(method, ...params), /Wrong parameter/);
  assert.equal(plans.current().state, 'proposed');
});
