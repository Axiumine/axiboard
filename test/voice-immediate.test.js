// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Everything said or typed to the voice comes in at one place: the order in
// which it is read, what is done, what is asked, and what the user is told.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { settled } = require('../testing/voice-app');
const { GIRASOLE, talkingTo } = require('../testing/voice-immediate');

const { OthersText } = require(srcPaths.file('src/main/voice/answers'));
const { wordsOf } = require(srcPaths.file('src/main/voice/heard-words'));
const { TABS } = require(srcPaths.file('src/main/voice/places'));

const told = ({ said, action, outcome, state }) => [said, action, outcome, state];
const WORKTREE = { permissionMode: null, worktree: true };

test('a new session: it starts at once, for the user, and is shown', async () => {
  const app = talkingTo();
  await app.say('Apri una nuova sessione Codex');
  assert.deepEqual(told(app.turn()), ['Apri una nuova sessione Codex', 'New Codex session in Girasole', 'The session is open.', 'done']);
  assert.deepEqual(app.launches.map(({ spec, trusted }) => [spec.projectPath, spec.runtime, trusted.origin, 'initialPrompt' in spec]), [['/work/girasole', 'codex', 'voice', false]]);
  assert.deepEqual(app.ran, [{ kind: 'session', sessionId: 'new-1' }]);
  assert.deepEqual([app.confirmations.list(), app.voice.changes.list().length], [[], 1]);
  assert.deepEqual(app.told.map(turns => turns.at(-1).state), ['working', 'working', 'done']);
});

test('the user may open as many as they ask for', async () => {
  const app = talkingTo();
  for (let nth = 0; nth < 5; nth++) await app.say('nuova sessione');
  assert.deepEqual([app.launches.length, app.confirmations.list()], [5, []]);
});

test('one that makes a worktree waits for a yes, spoken or clicked', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  const app = talkingTo();
  Object.assign(app.world.settings, WORKTREE);
  const asked = app.say('nuova sessione');
  await settled();
  const [question] = app.confirmations.list();
  assert.deepEqual([question.sessionId, question.tool, question.answers, question.projectId, question.expiresAt - question.askedAt], ['user:voice', 'start_empty_session_in_worktree', 'voice-or-click', 'girasole', 60_000]);
  assert.match(question.title, /in a new worktree$/);
  assert.deepEqual([app.turn().state, app.turn().outcome, app.launches.length], ['asks', 'It makes a new worktree: say yes, or click Allow.', 0]);
  await app.say('nuova sessione');
  assert.deepEqual([app.turn().state, app.turn().outcome], ['failed', 'Another question of the voice waits for you: answer that one first.']);
  app.confirmations.answer(question.id, true);
  await asked;
  assert.deepEqual([app.launches.length, app.immediate.turns()[0].outcome], [1, 'The session is open.']);
});

test('a yes to a question that is not in front of the user brings it there, and is said again', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  const app = talkingTo();
  Object.assign(app.world.settings, WORKTREE);
  const asked = app.say('nuova sessione');
  await settled();
  const [{ id }] = app.confirmations.list();
  t.mock.timers.tick(5000);
  await app.say('sì');
  assert.deepEqual([app.turn().state, app.turn().outcome, app.shown.times, app.launches.length], ['asks', 'Look at it first: it is in front of you now. Then say it again.', 1, 0]);
  for (let time = 0; time < 5; time++) {
    app.confirmations.inSight(id, 1, true);
    t.mock.timers.tick(250);
  }
  await app.say('sì');
  await asked;
  assert.deepEqual([app.shown.times, app.launches.length], [1, 1]);
});

test('with a no, no answer or the question taken away, no session starts', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  const app = talkingTo();
  Object.assign(app.world.settings, WORKTREE);
  const outcomes = [];
  const ends = [id => app.confirmations.answer(id, false), () => { t.mock.timers.tick(60_000); }, () => { app.confirmations.sessionClosed('user:voice'); }];
  for (const end of ends) {
    const asked = app.say('nuova sessione');
    await settled();
    end(app.confirmations.list()[0].id);
    await asked;
    outcomes.push(app.turn().outcome);
  }
  assert.deepEqual(outcomes, ['You said no: nothing was started.', 'There was no answer in time: nothing was started.', 'The question was taken away: nothing was started.']);
  assert.deepEqual(app.launches, []);
});

test('why it could not be done is told, and never logged with what was said', async () => {
  const app = talkingTo({ voice: { answer: () => ({ error: 'The folder is gone.' }) }, answer: ({ kind }) => (kind === 'settings' ? { outcome: 'refused', why: 'Not now.' } : { outcome: 'no-place' }) });
  await app.say('nuova sessione');
  assert.deepEqual([app.turn().state, app.turn().outcome], ['failed', 'The session did not start. The folder is gone.']);
  await app.say('apri le impostazioni');
  assert.deepEqual([app.turn().state, app.turn().outcome], ['failed', 'Not now.']);
  await app.say('vai al piano');
  assert.match(app.turn().outcome, /^It could not be shown now/);
  assert.deepEqual(app.errors, []);
  const hidden = talkingTo({ answer: () => ({ outcome: 'no-place' }) });
  await hidden.say('nuova sessione');
  assert.deepEqual([hidden.turn().state, hidden.turn().outcome], ['done', 'The session was started. It is in the list of sessions.']);
  // A window that was still reading its lists has it the second time.
  let asked = 0;
  const slow = talkingTo({ answer: () => { asked += 1; return { outcome: asked === 1 ? 'no-place' : 'done' }; } });
  await slow.say('Apri una nuova sessione');
  assert.deepEqual([slow.ran.length, slow.turn().outcome], [2, 'The session is open.']);
  const off = talkingTo();
  off.host.isCliEnabled = () => false;
  await off.say('nuova sessione codex');
  assert.equal(off.turn().state, 'failed');
  assert.doesNotMatch(off.turn().outcome, /went wrong/);
  const broken = talkingTo({ answer: () => { throw new Error('lost'); } });
  await broken.say('mostrami le notifiche segrete, anzi le notifiche');
  await broken.say('mostrami le notifiche');
  assert.equal(broken.turn().outcome, 'Something went wrong, and it was not done.');
  assert.deepEqual([broken.errors.length, JSON.stringify(broken.errors).includes('notifiche')], [1, false]);
});

test('several by a name: a numbered list, and the one that is said or clicked', async () => {
  const app = talkingTo();
  await app.say('vai alla sessione login');
  const list = app.turn();
  assert.deepEqual([list.state, list.outcome, app.ran], ['asks', 'Say its number, or click it.', []]);
  assert.deepEqual(list.card, { title: 'Which one?', isChoice: true, rows: [{ text: 'Go to Login page', detail: 'Session of Girasole' }, { text: 'Go to Login test', detail: 'Session of Acme API' }] });
  await app.say('la seconda');
  assert.deepEqual([app.ran, told(app.turn())], [[{ kind: 'session', sessionId: 'login' }], ['la seconda', 'Go to Login test', 'Done.', 'done']]);
  assert.deepEqual([app.immediate.turns()[0].card, app.immediate.turns()[0].outcome], [null, 'Chosen: Go to Login test']);

  await app.say('vai alla sessione login');
  const { id } = app.turn();
  await app.immediate.pick(id - 1, 1);
  await app.immediate.pick(id, 7);
  assert.equal(app.ran.length, 1, 'another turn\'s list, or a line it has not');
  await app.immediate.pick(id, 1);
  assert.deepEqual([app.ran.at(-1), app.turn().id, app.turn().state], [{ kind: 'session', sessionId: 'page' }, id, 'done']);
  await app.immediate.pick(id, 1);
  await app.say('la prima');
  assert.deepEqual([app.ran.length, app.turn().state], [2, 'unknown'], 'it is chosen from once');
});

test('a list goes with a no, a stop, or anything else that is said', async () => {
  const app = talkingTo();
  for (const [said, state] of [['no', 'done'], ['annulla', 'done'], ['bel tempo oggi', 'unknown'], ['apri le impostazioni', 'done']]) {
    await app.say('vai alla sessione login');
    const { id } = app.turn();
    await app.say(said);
    const list = app.immediate.turns().find(turn => turn.id === id);
    assert.deepEqual([list.card, list.outcome, app.turn().state], [null, 'Nothing was chosen.', state], said);
    await app.say('la prima');
    assert.equal(app.turn().state, 'unknown', `the first, after ${said}`);
  }
  assert.deepEqual(app.ran, [{ kind: 'settings' }]);
});

test('a number said before the list was there chooses nothing, and leaves it there', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const app = talkingTo();
  await app.say('vai alla sessione login');
  await app.say('la prima', 999_000);
  assert.deepEqual([app.ran, app.turn().state, app.immediate.turns()[0].card.rows.length], [[], 'asks', 2]);
  await app.say('la prima');
  assert.equal(app.ran.length, 1);
});

test('a long list has the first nine, and says so', async () => {
  const projects = [...GIRASOLE, ...Array.from({ length: 12 }, (_, at) => ({ id: `n${at}`, name: `Negozio ${at}`, root: `/work/n${at}` }))];
  const app = talkingTo({ projects });
  await app.say('vai al progetto negozio');
  assert.deepEqual([app.turn().card.rows.length, app.turn().outcome], [9, 'Say its number, or click it. The first 9 of 12 are here: say more of the name for another.']);
});

test('nothing by that name: what is nearly called so is asked about, or the name is told back', async () => {
  const app = talkingTo();
  await app.say('apri il progetto Borse');
  assert.deepEqual([app.turn().state, app.turn().card], ['asks', { title: 'Nothing is called just that. Did you mean one of these?', isChoice: true, rows: [{ text: 'Go to Borsa', detail: 'Project' }] }]);
  await app.say('la prima');
  assert.deepEqual(app.ran, [{ kind: 'project', projectId: 'borsa' }]);
  await app.say('nuova sessione in Tulipano');
  assert.deepEqual([app.turn().state, app.turn().outcome], ['unknown', 'Nothing was found by the name "tulipano". Nothing was done.']);
  await app.say('che ore sono');
  assert.deepEqual(told(app.turn()), ['che ore sono', '', 'That is no command I know. Nothing was done.', 'unknown']);
});

test('with no projects at all there is nowhere to do it', async () => {
  const app = talkingTo({ projects: [] });
  await app.say('nuova sessione');
  assert.deepEqual([app.turn().state, app.turn().outcome], ['unknown', 'There is no project to do it in. Nothing was done.']);
});

test('in no project, a session or a tab asks which one', async () => {
  const app = talkingTo();
  app.world.place = null;
  await app.say('nuova sessione');
  assert.deepEqual(app.turn().card.rows.map(({ text }) => text), ['New session in Girasole', 'New session in Acme API', 'New session in Axiboard Mobile', 'New session in Borsa']);
  await app.say('vai al piano');
  assert.equal(app.turn().card.rows[0].text, 'Open Plan of Girasole');
  assert.deepEqual([app.launches, app.ran], [[], []]);
});

test('a decision is read before any command, and says what it did', async () => {
  const app = talkingTo();
  await app.say('annulla l\'ultima cosa');
  assert.deepEqual(told(app.turn()), ['annulla l\'ultima cosa', 'Undo the last thing', 'The voice did nothing that is left to undo.', 'failed']);
  await app.say('nuova sessione');
  await app.say('undo the last thing');
  assert.deepEqual([app.turn().state, app.turn().outcome.startsWith('The last thing cannot be undone: ')], ['failed', true]);
  await app.say('sì');
  assert.equal(app.turn().state, 'unknown', 'nothing is open, so a yes is for nothing');
});

test('only the last five things said are kept', async () => {
  const app = talkingTo();
  for (let nth = 0; nth < 7; nth++) await app.say(`frase ${nth}`);
  assert.deepEqual(app.immediate.turns().map(({ said }) => said), ['frase 2', 'frase 3', 'frase 4', 'frase 5', 'frase 6']);
});

test('every decision has its words', () => {
  const what = new OthersText('Pinned "Login"');
  const all = [
    [{ did: 'answered', yes: true }, 'done'], [{ did: 'answered', yes: false }, 'done'], [{ did: 'approved', mode: 'do-it' }, 'done'], [{ did: 'approved', mode: 'guide' }, 'done'],
    [{ did: 'click-only' }, 'asks'], [{ did: 'too-soon' }, 'asks'], [{ did: 'look-first' }, 'asks'], [{ did: 'which-one' }, 'asks'], [{ did: 'who-does-it' }, 'asks'], [{ did: 'withdrawn' }, 'done'],
    [{ did: 'stopped' }, 'done'], [{ did: 'paused' }, 'done'], [{ did: 'resumed' }, 'done'], [{ did: 'step-removed', step: 2 }, 'done'], [{ did: 'no-step', step: 9 }, 'failed'],
    [{ did: 'already-done', step: 1 }, 'failed'], [{ did: 'only-step', step: 1 }, 'failed'], [{ did: 'explain', about: 'question' }, 'asks'], [{ did: 'explain', about: 'plan' }, 'asks'],
    [{ did: 'undone', what }, 'done'], [{ did: 'not-undone', what, why: new OthersText('It changed since.') }, 'failed'],
  ];
  for (const [heard, state] of all) {
    const words = wordsOf(heard.did, heard);
    assert.equal(words.state, state, heard.did);
    assert.ok(words.action && words.outcome, heard.did);
  }
  assert.equal(wordsOf('not-undone', { did: 'not-undone', what, why: new OthersText('It changed since.') }).outcome, 'Not undone: Pinned "Login". It changed since.');
  assert.ok(Object.values(TABS).every(({ label }) => label));
});
