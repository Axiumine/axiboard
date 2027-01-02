// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user does with the board by a click, and what comes from its page:
// one act at a time, checked, from the pages of the app alone.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { appPageEvent } = require('../testing/app-page-event');

const { PlanActs } = require(srcPaths.file('src/main/reasoning/plan-acts'));
const { actIn, registerVoicePlan } = require(srcPaths.file('src/main/ipc/voice-plan'));

/** Everything answers `answers[name]`, and what was called is in `did`. */
function acting(answers = {}) {
  const did = [];
  const part = (...names) =>
    Object.fromEntries(
      names.map((name) => [
        name,
        (...args) => {
          did.push([name, ...args]);
          return answers[name];
        },
      ]),
    );
  const acts = new PlanActs({
    board: part('think', 'thinkWith', 'again', 'change', 'explain', 'cancel', 'isRewriting', 'askedFromDevice'),
    work: part('stepDone', 'tryAgain', 'isAtScreen'),
    where: part('show'),
    plans: part('approve', 'approveFromDevice', 'goesOnFromDevice', 'removeStep', 'stop', 'pause', 'resume'),
    openSession: async (id) => {
      did.push(['open', id]);
      return answers.open;
    },
  });
  return { acts, did };
}
const EXACT = { id: 'a', revision: 1, hash: 'h' };
const WHERE = { act: 'show-where', plan: EXACT, stepId: 'step-1', app: 'Notes', goesTo: 'Claude Code' };
const NOT_NOW = 'It cannot be done now: the plan is not as it was.';

test('each act does its own thing, and says nothing when it is done', async () => {
  const { acts, did } = acting({ removeStep: 'removed', explain: 'thinking', change: 'thinking', thinkWith: 'thinking', again: 'thinking', cancel: true, stop: true, pause: true, resume: true, stepDone: true, tryAgain: true, open: true, show: '' });
  const all = [
    { act: 'remove-step', plan: EXACT, stepId: 'step-2' },
    { act: 'explain', step: 1 },
    { act: 'explain-all' },
    { act: 'change', wanted: 'x' },
    { act: 'think-with', provider: 'codex' },
    { act: 'think-again' },
    { act: 'cancel-thinking' },
    { act: 'stop' },
    { act: 'pause' },
    { act: 'resume' },
    { act: 'step-done', plan: EXACT, stepId: 'step-1' },
    { act: 'try-again' },
    { act: 'open-session', sessionId: 's' },
    WHERE,
  ];
  for (const act of all) assert.equal(await acts.act(act), '', act.act);
  assert.deepEqual(did, [['removeStep', EXACT, 'step-2'], ['explain', 1], ['explain', null], ['change', 'x'], ['thinkWith', 'codex'], ['again'], ['cancel'], ['stop'], ['pause'], ['resume'], ['stepDone', EXACT, 'step-1'], ['tryAgain'], ['open', 's'], ['show', WHERE]]);
});

test('from a device, what has something go on is marked as such first, and what only ends or reads is not', async () => {
  const { acts, did } = acting({ change: 'thinking', explain: 'thinking', resume: true, tryAgain: true, stop: true });
  for (const act of [{ act: 'change', wanted: 'x' }, { act: 'resume' }, { act: 'try-again' }]) assert.equal(await acts.actFromDevice(act), '', act.act);
  const marks = [['goesOnFromDevice'], ['askedFromDevice']];
  assert.deepEqual(did, [...marks, ['change', 'x'], ['isAtScreen'], ...marks, ['resume'], ...marks, ['tryAgain']]);
  did.length = 0;
  for (const act of [{ act: 'stop' }, { act: 'explain', step: 1 }]) assert.equal(await acts.actFromDevice(act), '');
  assert.deepEqual(did, [['stop'], ['explain', 1]]);
});

test('from a device nobody looks at the screen, opens a window or takes up the mouse that was paused', async () => {
  const { acts, did } = acting({ isAtScreen: true });
  for (const act of [WHERE, { act: 'open-session', sessionId: 's' }]) assert.equal(await acts.actFromDevice(act), 'This is done at the computer.');
  assert.match(await acts.actFromDevice({ act: 'resume' }), /have it go on at the computer/);
  assert.deepEqual(did, [['isAtScreen']]);
});

test('the yes of a device is for the text it shows, and never for one that is being written again', () => {
  const { acts, did } = acting({ approveFromDevice: 'approved' });
  assert.equal(acts.approveFromDevice(EXACT, 'do-it'), '');
  assert.deepEqual(did, [['isRewriting'], ['approveFromDevice', EXACT, 'do-it']]);
  assert.equal(acting({ approveFromDevice: 'changed' }).acts.approveFromDevice(EXACT, 'guide'), 'The plan changed meanwhile: read it again.');
  assert.match(acting({ isRewriting: true }).acts.approveFromDevice(EXACT, 'do-it'), /being thought through again/);
});

test('what is not done says why', async () => {
  const why = async (act, answers) => acting(answers).acts.act(act);
  assert.equal(await why({ act: 'remove-step', plan: EXACT, stepId: 'step-1' }, { removeStep: 'only-step' }), 'It is the only step of the plan.');
  assert.equal(await why({ act: 'remove-step', plan: EXACT, stepId: 'step-1' }, { removeStep: 'changed' }), 'The plan changed meanwhile: look at it again.');
  assert.equal(await why({ act: 'step-done', plan: EXACT, stepId: 'step-1' }, { stepDone: false }), NOT_NOW);
  assert.equal(await why({ act: 'change', wanted: 'x' }, { change: 'at-work' }), 'The plan is being carried out. Pause or stop it first.');
  assert.equal(await why({ act: 'explain-all' }, { explain: 'no-plan' }), NOT_NOW);
  assert.equal(await why({ act: 'pause' }, { pause: false }), NOT_NOW);
  assert.equal(await why({ act: 'open-session', sessionId: 's' }, { open: false }), 'The session could not be shown now.');
  assert.equal(await why(WHERE, { show: 'It is looking already.' }), 'It is looking already.');
});

test('a yes is for the text that is there: not while another is written', () => {
  const yes = acting({ approve: 'approved', isRewriting: false });
  assert.equal(yes.acts.approve(EXACT, 'guide'), '');
  assert.deepEqual(yes.did.at(-1), ['approve', EXACT, 'guide']);
  assert.match(acting({ approve: 'not-in-sight' }).acts.approve(EXACT, 'do-it'), /in sight first/);
  const rewriting = acting({ isRewriting: true });
  assert.match(rewriting.acts.approve(EXACT, 'do-it'), /being thought through again/);
  assert.equal(rewriting.did.length, 1);
});

test('an act of the page is taken only with all it needs', () => {
  assert.deepEqual(
    [
      { act: 'stop', step: 4 },
      { act: 'remove-step', plan: { ...EXACT, x: 1 }, stepId: 'step-2' },
      { act: 'step-done', plan: EXACT, stepId: 'step-1' },
      { act: 'step-done' },
      { act: 'explain', step: 2 },
      { act: 'explain', step: 1.5 },
      { act: 'remove-step' },
      { act: 'think-with', provider: 'codex' },
      { act: 'think-with' },
      { act: 'open-session', sessionId: 's' },
      { act: 'change', wanted: ' usa Codex ' },
      { act: 'change', wanted: '  ' },
      { act: 'approve' },
      { act: 'constructor' },
      null,
      'stop',
    ].map(actIn),
    [
      { act: 'stop' },
      { act: 'remove-step', plan: EXACT, stepId: 'step-2' },
      { act: 'step-done', plan: EXACT, stepId: 'step-1' },
      null,
      { act: 'explain', step: 2 },
      null,
      null,
      { act: 'think-with', provider: 'codex' },
      null,
      { act: 'open-session', sessionId: 's' },
      { act: 'change', wanted: 'usa Codex' },
      null,
      null,
      null,
      null,
      null,
    ],
  );
  assert.equal(actIn({ act: 'change', wanted: 'x'.repeat(9000) }).wanted.length, 4000);
});

test('a look is asked for with the app and with who gets the picture, or it is not asked for', () => {
  assert.deepEqual(actIn({ ...WHERE, more: 1 }), WHERE);
  assert.deepEqual(actIn({ ...WHERE, goesTo: null }), { ...WHERE, goesTo: null });
  for (const wrong of [{ stepId: 1 }, { app: '' }, { app: undefined }, { goesTo: undefined }, { goesTo: 7 }]) assert.equal(actIn({ ...WHERE, ...wrong }), null);
});

test('only a page of the app is heard, and only one in front of the user shows the plan', async () => {
  const handlers = new Map();
  const [seen, read] = [[], []];
  const { acts, did } = acting({ approve: 'approved', stop: true });
  registerVoicePlan(
    {
      handle: (channel, handler) => {
        handlers.set(channel, handler);
      },
    },
    {
      board: { view: () => 'the board' },
      acts,
      plans: {
        inSight: (...args) => {
          seen.push(args);
        },
      },
      where: {
        inSight: (...args) => {
          read.push(args);
        },
      },
      isPageInFront: ({ id }) => id === 1,
    },
  );
  const page = (id) => {
    const event = appPageEvent();
    return { ...event, sender: { ...event.sender, id } };
  };
  const call = (channel, ...args) => handlers.get(channel)(...args);
  assert.deepEqual([call('get-voice-board', page(1)), call('get-voice-board', null)], ['the board', null]);
  call('voice-plan-in-sight', page(1), EXACT, true);
  call('voice-plan-in-sight', page(2), EXACT, true);
  call('voice-plan-in-sight', page(1), null, 'true');
  call('voice-plan-in-sight', null, EXACT, true);
  assert.deepEqual(seen, [
    [EXACT, 1, true],
    [EXACT, 2, false],
    [{ id: 'undefined', revision: NaN, hash: 'undefined' }, 1, false],
  ]);
  // Of a step, the page says that who gets the picture can be read: that is no plan that was read.
  const where = { stepId: 'step-1', goesTo: 'Claude Code' };
  call('voice-plan-in-sight', page(1), { ...EXACT, where }, true);
  call('voice-plan-in-sight', page(2), { ...EXACT, where: { stepId: 7 } }, true);
  assert.deepEqual(
    [seen.length, read],
    [
      3,
      [
        [{ plan: EXACT, ...where }, 1, true],
        [{ plan: EXACT, stepId: '', goesTo: '' }, 2, false],
      ],
    ],
  );
  assert.deepEqual([call('approve-voice-plan', null, EXACT, 'do-it'), call('approve-voice-plan', page(1), EXACT, 'yes'), call('act-on-voice-plan', null, { act: 'stop' }), call('act-on-voice-plan', page(1), { act: 'x' })], Array(4).fill('It was not done.'));
  assert.deepEqual(did, []);
  assert.deepEqual([call('approve-voice-plan', page(1), EXACT, 'do-it'), await call('act-on-voice-plan', page(1), { act: 'stop' })], ['', '']);
});
