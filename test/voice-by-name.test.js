// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Always listening takes whatever says the app's name: a video, a page that is
// read aloud, a program that speaks. So what it hears can refuse and stop, and
// never say yes. Every way of a yes is here: one that is new, and is not known
// to these tests, fails them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createVoiceApp, settled } = require('../testing/voice-app');
const { talkingTo } = require('../testing/voice-immediate');
const srcPaths = require('../testing/paths');

/** @type {typeof import('../src/main/voice/spoken-control')} */
const { SpokenControl } = require(srcPaths.file('src/main/voice/spoken-control'));
/** @type {typeof import('../src/main/voice/levels')} */
const { BY_NAME } = require(srcPaths.file('src/main/voice/levels'));
/** @type {typeof import('../src/main/voice/heard-words')} */
const { wordsOf } = require(srcPaths.file('src/main/voice/heard-words'));

/** Each thing that can be decided, as it is said. */
const SAID = {
  yes: 'sì', 'do-it': 'fallo tu', guide: 'guidami', resume: 'riprendi', undo: 'annulla l\'ultima cosa', again: 'riprova', 'show-where': 'fammi vedere dove', pick: 'la prima',
  no: 'no', stop: 'stop', cancel: 'annulla', pause: 'aspetta', explain: 'spiega meglio', 'explain-step': 'spiega il passo 1', 'step-done': 'fatto', 'remove-step': 'togli il passo 1',
};
/** What a yes does, whoever says it. */
const YES = ['board.again', 'changes.undoLast', 'confirmations.answerByVoice yes', 'list.pick', 'plans.approveByVoice', 'plans.resume', 'where.showByVoice', 'work.tryAgain'];

/** Something is open, and all that is asked of the app is written down: `asked` has a question, `state` a plan, `lines` a list. */
function decidingOn({ asked = false, state = '', lines = 0 }) {
  const calls = /** @type {string[]} */ ([]);
  const answers = {
    'confirmations.list': () => (asked ? [{ id: 'q', sessionId: 'user:voice', askedAt: 0, answers: 'voice-or-click' }] : []),
    'confirmations.answerByVoice': () => 'taken', 'plans.current': () => (state ? { state, apps: [], proposedAt: 0, content: { questions: [] } } : null), 'plans.isOpen': () => state !== '',
    'plans.approveByVoice': () => 'approved', 'plans.removeStepByVoice': () => 'removed', 'work.stepDoneByVoice': () => 'done', 'where.showByVoice': () => ({ did: 'looking', whyNot: '' }),
    'board.again': () => 'no-plan', 'board.explain': () => 'thinking', 'board.view': () => null, 'board.isRewriting': () => false,
  };
  const watched = (/** @type {string} */ of) => new Proxy({}, { get: (_, method) => (/** @type {unknown[]} */ ...args) => {
    const call = `${of}.${String(method)}`;
    const answer = args[1] ? 'yes' : 'no';
    calls.push(call === 'confirmations.answerByVoice' ? `${call} ${answer}` : call);
    return answers[call]?.();
  } });
  const confirmations = watched('confirmations');
  const spoken = new SpokenControl(/** @type {any} */ ({
    confirmations: () => confirmations, ...Object.fromEntries(['plans', 'changes', 'board', 'work', 'where'].map(of => [of, watched(of)])), projects: () => [], byHand: what => `Press the keys and say ${what}, or click`,
  }));
  spoken.list.offer(lines);
  const pick = spoken.list.pick.bind(spoken.list);
  spoken.list.pick = (...args) => { calls.push('list.pick'); return pick(...args); };
  return { calls, spoken };
}

const OPEN = [{}, { asked: true }, { state: 'proposed' }, { state: 'approved' }, { state: 'paused' }, { lines: 1 }, { lines: 2 }, { state: 'proposed', lines: 1 }, { state: 'proposed', asked: true }];

/** All that is asked of the app by every word, with anything open, when the microphone was opened so. */
async function askedBy(/** @type {'hand' | 'name'} */ by) {
  const all = new Set();
  for (const open of OPEN) {
    for (const said of Object.values(SAID)) {
      const { calls, spoken } = decidingOn(open);
      await spoken.hear(said, Date.now(), by);
      for (const call of calls) all.add(call);
    }
  }
  return all;
}

test('of all that the words can do, what always listening cannot is each way of a yes, and no other', async () => {
  assert.deepEqual(Object.keys(SAID).sort(), Object.keys(BY_NAME).sort(), 'a new word: say here how it is said, and whether it is a yes');
  const [byHand, byName] = [await askedBy('hand'), await askedBy('name')];
  assert.deepEqual([...byHand].filter(call => !byName.has(call)).sort(), YES);
  assert.deepEqual([...byName].filter(call => !byHand.has(call)), []);
});

test('what always listening hears goes to the voice\'s words and to what stops the screen, and to nobody else', () => {
  const files = fs.readdirSync(srcPaths.file('src/main'), { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.ts'));
  const heardIn = files.filter(file => /\b(?:listening|listener)\.(?:onCommand|during)\(/i.test(fs.readFileSync(path.join(srcPaths.file('src/main'), file), 'utf8')));
  assert.deepEqual(heardIn.map(file => file.split(path.sep).join('/')).sort(), ['app/screen-control-wiring.ts', 'app/voice-wiring.ts', 'listening/service.ts']);
});

const WORK = { project: 'App', prompt: 'Fix the parser' };
const PLAN = { goal: 'A page', steps: [{ text: 'Look', does: ['adds'] }, { text: 'Read', does: ['adds'] }] };

/** The voice with its real questions and plans, all in sight. */
function speaking(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  const app = createVoiceApp();
  const { control, plans, spoken } = app.voice;
  const conversation = control.startConversation();
  t.after(() => { app.confirmations.closeAll(); plans.stop(); });
  const inSight = (tell) => { for (let time = 0; time < 5; time++) { tell(); t.mock.timers.tick(250); } };
  return {
    ...app,
    say: (said, by) => spoken.hear(said, Date.now(), by),
    ask: async () => {
      await control.call('start_session', WORK, conversation);
      const [{ id }] = app.confirmations.list();
      inSight(() => { app.confirmations.inSight(id, 1, true); });
    },
    propose: () => {
      const plan = control.propose(PLAN, conversation);
      inSight(() => { plans.inSight(plan, 1, true); });
    },
  };
}
const BY_HAND = { did: 'by-hand', how: 'Press the microphone and say it, or click' };

test('"Axiboard, yes" answers no question: with the microphone opened by hand it does', async (t) => {
  const app = speaking(t);
  await app.ask();
  for (const said of ['sì', 'yes', 'fallo tu']) assert.deepEqual(await app.say(said, 'name'), BY_HAND, said);
  await settled();
  assert.deepEqual([app.launches.length, app.confirmations.list().length], [0, 1]);
  assert.deepEqual(await app.say('sì', 'hand'), { did: 'answered', yes: true });
  await settled();
  assert.equal(app.launches.length, 1);
});

test('"Axiboard, no" and "Axiboard, stop" take a question away', async (t) => {
  const app = speaking(t);
  await app.ask();
  assert.deepEqual(await app.say('no', 'name'), { did: 'answered', yes: false });
  await app.ask();
  assert.deepEqual(await app.say('annulla', 'name'), { did: 'withdrawn' });
  assert.deepEqual([app.launches, app.confirmations.list()], [[], []]);
});

test('a plan is neither approved nor gone on with by the name; it is held and stopped', async (t) => {
  const app = speaking(t);
  const state = () => app.voice.plans.current()?.state;
  app.propose();
  for (const said of ['sì', 'fallo tu', 'guidami']) assert.deepEqual([await app.say(said, 'name'), state()], [BY_HAND, 'proposed'], said);
  await app.say('guidami', 'hand');
  assert.deepEqual([await app.say('aspetta', 'name'), state()], [{ did: 'paused' }, 'paused']);
  assert.deepEqual([await app.say('riprendi', 'name'), state()], [BY_HAND, 'paused']);
  assert.deepEqual([await app.say('riprendi', 'hand'), state()], [{ did: 'resumed' }, 'approved']);
  assert.deepEqual([await app.say('stop', 'name'), state()], [{ did: 'stopped' }, 'stopped']);
});

test('with nothing to say yes to, the words go on as any others', async (t) => {
  const app = speaking(t);
  for (const said of ['sì', 'fallo tu', 'guidami', 'riprendi', 'la prima']) assert.equal(await app.say(said, 'name'), null, said);
  app.propose();
  t.mock.timers.tick(31 * 60_000);
  assert.deepEqual(await app.say('sì', 'name'), { did: 'expired' });
});

test('a list that starts something is chosen from by hand; one that only opens what there is takes its number from anybody', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  const app = talkingTo();
  await app.say('nuova sessione?', 'name');
  assert.equal(app.turn().outcome, 'Press the microphone and say yes, or click it.');
  app.read(t);
  for (const said of ['sì', 'la prima']) await app.say(said, 'name');
  assert.deepEqual([app.launches.length, app.turn().state, app.turn().outcome], [0, 'asks', wordsOf('by-hand', BY_HAND).outcome]);
  await app.say('la prima', 'hand');
  assert.equal(app.launches.length, 1);
  app.ran.length = 0;
  await app.say('vai alla sessione login', 'name');
  assert.equal(app.turn().outcome, 'Say its number, or click it.');
  app.read(t);
  await app.say('la seconda', 'name');
  assert.deepEqual(app.ran, [{ kind: 'session', sessionId: 'login' }]);
});

test('whoever said yes by the name is told how to, with the question in front of them', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  const app = talkingTo();
  app.confirmations.request({ sessionId: 'user:voice', from: 'Voice', tool: 'start_session', title: 'Start?', details: [], answers: 'voice-or-click' });
  await app.say('sì', 'name');
  assert.deepEqual([app.turn().state, app.turn().outcome, app.shown.times], ['asks', 'A sound of the computer can say this too, so it does not count. Press the microphone and say it, or click.', 1]);
  app.confirmations.closeAll();
});
