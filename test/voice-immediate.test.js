// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Everything said or typed to the voice comes in at one place: the order in
// which it is read, what is done, what is asked, and what the user is told.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { settled } = require('../testing/voice-app');
const { talkingTo } = require('../testing/voice-immediate');

const { whyRefused } = require(srcPaths.file('src/common/shortcuts/app-commands'));

const words = (text, name) => (name ? `${text} ${name}` : text);
const told = ({ said, action, name, outcome, state }) => [said, words(action, name), outcome, state];
/** The test moves the clock: a list is chosen from by voice once it could be read. */
const clock = (t) => t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
const WORKTREE = { permissionMode: null, worktree: true };

test('a new session: it starts at once, for the user, and is shown', async () => {
  const app = talkingTo();
  await app.say('Apri una nuova sessione Codex');
  assert.deepEqual(told(app.turn()), ['Apri una nuova sessione Codex', 'New Codex session in Girasole', 'The session is open.', 'done']);
  assert.deepEqual(
    app.launches.map(({ spec, trusted }) => [spec.projectPath, spec.runtime, trusted.origin, 'initialPrompt' in spec]),
    [['/work/girasole', 'codex', 'voice', false]],
  );
  assert.deepEqual(app.ran, [{ kind: 'session', sessionId: 'new-1' }]);
  assert.deepEqual([app.confirmations.list(), app.voice.changes.list().length], [[], 1]);
  assert.deepEqual(
    app.told.map((turns) => turns.at(-1).state),
    ['working', 'working', 'done'],
  );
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
  assert.deepEqual([app.turn().state, app.turn().outcome, app.launches.length], ['asks', 'It makes a new worktree. Press the microphone and say yes, or click Allow.', 0]);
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
  const ends = [
    (id) => app.confirmations.answer(id, false),
    () => {
      t.mock.timers.tick(60_000);
    },
    () => {
      app.confirmations.sessionClosed('user:voice');
    },
  ];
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

test('what the app does and the voice does not is told as it is, and no model takes it for something else', async () => {
  const asked = [];
  const answer = (command) => {
    const why = whyRefused(command);
    return why === null ? { outcome: 'done' } : { outcome: 'refused', why };
  };
  const app = talkingTo({
    answer,
    ask: async (said) => {
      asked.push(said);
    },
  });
  const came = async (said) => {
    await app.say(said);
    const { state, action, outcome } = app.turn();
    return [state, action, outcome];
  };
  for (const said of ['Apri un terminale nuovo.', 'apri un nuovo terminale', 'avvia un terminale', 'Open a new terminal', 'can you start a terminal?']) {
    assert.deepEqual(await came(said), ['failed', 'New terminal', 'The voice does not do this. It starts a terminal.'], said);
  }
  for (const said of ['dividi lo schermo a destra', 'Split the screen to the right, please']) assert.deepEqual(await came(said), ['failed', 'Split right', 'The voice does not do this. It starts a session beside the one in front.'], said);
  for (const said of ['split the view downwards', 'dividi la vista in basso']) assert.deepEqual(await came(said), ['failed', 'Split down', 'The voice does not do this. It starts a session below the one in front.'], said);
  assert.deepEqual([app.launches, asked], [[], []]);
  assert.deepEqual(await came('crea un nuovo progetto'), ['done', 'Open New project', 'Done.']);
  await app.say('dividi il lavoro in due');
  assert.deepEqual(asked, ['dividi il lavoro in due'], 'the rest is for the model');
});

test('why it could not be done is told, and never logged with what was said', async () => {
  const app = talkingTo({ voice: { answer: () => ({ error: 'The folder is gone.' }) }, answer: ({ kind }) => (kind === 'settings' ? { outcome: 'refused', why: 'Not now.' } : { outcome: 'no-place' }) });
  await app.say('nuova sessione');
  assert.deepEqual([app.turn().state, app.turn().outcome], ['failed', 'The session did not start. The folder is gone.']);
  await app.say('apri le impostazioni');
  assert.deepEqual([app.turn().state, app.turn().outcome], ['failed', 'The voice does not do this. Not now.']);
  await app.say('vai al piano');
  assert.match(app.turn().outcome, /^It could not be shown now/);
  assert.deepEqual(app.errors, []);
  const hidden = talkingTo({ answer: () => ({ outcome: 'no-place' }) });
  await hidden.say('nuova sessione');
  assert.deepEqual([hidden.turn().state, hidden.turn().outcome], ['done', 'The session was started. It is in the list of sessions.']);
  // A window that was still reading its lists has it the second time.
  let asked = 0;
  const slow = talkingTo({
    answer: () => {
      asked += 1;
      return { outcome: asked === 1 ? 'no-place' : 'done' };
    },
  });
  await slow.say('Apri una nuova sessione');
  assert.deepEqual([slow.ran.length, slow.turn().outcome], [2, 'The session is open.']);
  const off = talkingTo();
  off.host.isCliEnabled = () => false;
  await off.say('nuova sessione codex');
  assert.equal(off.turn().state, 'failed');
  assert.doesNotMatch(off.turn().outcome, /went wrong/);
  const broken = talkingTo({
    answer: () => {
      throw new Error('lost');
    },
  });
  await broken.say('mostrami le notifiche segrete, anzi le notifiche');
  await broken.say('mostrami le notifiche');
  assert.equal(broken.turn().outcome, 'Something went wrong, and it was not done.');
  assert.deepEqual([broken.errors.length, JSON.stringify(broken.errors).includes('notifiche')], [1, false]);
});

test('several by a name: a numbered list, and the one that is said or clicked', async (t) => {
  clock(t);
  const app = talkingTo();
  await app.say('vai alla sessione login');
  const list = app.turn();
  assert.deepEqual([list.state, list.outcome, app.ran], ['asks', 'Say its number, or click it.', []]);
  assert.deepEqual(list.card, {
    title: 'Which one?',
    isChoice: true,
    rows: [
      { text: 'Go to', name: 'Login page', detail: 'Session of Girasole' },
      { text: 'Go to', name: 'Login test', detail: 'Session of Acme API' },
    ],
  });
  app.read(t);
  await app.say('la seconda');
  assert.deepEqual([app.ran, told(app.turn())], [[{ kind: 'session', sessionId: 'login' }], ['la seconda', 'Go to Login test', 'Done.', 'done']]);
  assert.deepEqual([app.immediate.turns()[0].card, app.immediate.turns()[0].outcome], [null, 'Number 2 was chosen.']);

  await app.say('vai alla sessione login');
  const { id } = app.turn();
  await app.immediate.pick(id - 1, 1);
  await app.immediate.pick(id, 7);
  assert.equal(app.ran.length, 1, "another turn's list, or a line it has not");
  await app.immediate.pick(id, 1);
  assert.deepEqual([app.ran.at(-1), app.turn().id, app.turn().state], [{ kind: 'session', sessionId: 'page' }, id, 'done']);
  await app.immediate.pick(id, 1);
  await app.say('la prima');
  assert.deepEqual([app.ran.length, app.turn().state], [2, 'unknown'], 'it is chosen from once');
});

test('what the model finds by a name is a list as any other: the one that is chosen is opened, or it goes on with that', async (t) => {
  clock(t);
  const thingOf = (id, name, where) => ({ id, kind: 'session', name, where, opens: { kind: 'session', sessionId: id } });
  const found = [thingOf('page', 'Login page', 'Session of Girasole'), thingOf('login', 'Login test', 'Session of Acme API')];
  const wentOn = [];
  const app = talkingTo({
    ask: async (said, by, { offer, choose }) => {
      if (said.startsWith('dove')) offer(found);
      else
        choose(
          { action: 'Read', name: '' },
          found.map(({ name, where }) => ({
            name,
            where,
            goesOn: async ({ show }) => {
              wentOn.push(name);
              show({ state: 'done', outcome: 'It is green.' });
            },
          })),
        );
    },
  });
  await app.say('dove eravamo con il login');
  const { state, isThinking, card } = app.turn();
  assert.deepEqual([state, isThinking, app.ran], ['asks', false, []]);
  assert.deepEqual(card, {
    title: 'This is what there is by that name. Which one do you want to open?',
    isChoice: true,
    rows: [
      { text: 'Go to', name: 'Login page', detail: 'Session of Girasole' },
      { text: 'Go to', name: 'Login test', detail: 'Session of Acme API' },
    ],
  });
  app.read(t);
  await app.say('la seconda');
  assert.deepEqual([app.ran, told(app.turn())], [[{ kind: 'session', sessionId: 'login' }], ['la seconda', 'Go to Login test', 'Done.', 'done']]);

  await app.say('come vanno i test del login');
  assert.deepEqual([app.turn().card.title, app.turn().card.rows.map(({ text, name }) => words(text, name))], ['Which one?', ['Read Login page', 'Read Login test']]);
  await app.immediate.pick(app.turn().id, 1);
  assert.deepEqual([wentOn, app.turn().outcome, app.ran.length], [['Login page'], 'It is green.', 1]);
});

test('a list goes with a no, a stop, or anything else that is said', async () => {
  const app = talkingTo();
  for (const [said, state] of [
    ['no', 'done'],
    ['annulla', 'done'],
    ['bel tempo oggi', 'unknown'],
    ['apri le impostazioni', 'done'],
  ]) {
    await app.say('vai alla sessione login');
    const { id } = app.turn();
    await app.say(said);
    const list = app.immediate.turns().find((turn) => turn.id === id);
    assert.deepEqual([list.card, list.outcome, app.turn().state], [null, 'Nothing was chosen.', state], said);
    await app.say('la prima');
    assert.equal(app.turn().state, 'unknown', `the first, after ${said}`);
  }
  assert.deepEqual(app.ran, [{ kind: 'settings' }]);
});

test('a number said before the list was there chooses nothing, and leaves it there', async (t) => {
  clock(t);
  const app = talkingTo();
  await app.say('vai alla sessione login');
  app.read(t);
  await app.say('la prima', 'hand', 999_000);
  assert.deepEqual([app.ran, app.turn().state, app.immediate.turns()[0].card.rows.length], [[], 'asks', 2]);
  await app.say('la prima');
  assert.equal(app.ran.length, 1);
});

test('a number counts only while the list is in front of the user, and for a minute', async (t) => {
  clock(t);
  const app = talkingTo();
  await app.say('vai alla sessione login');
  const { id } = app.turn();
  await app.say('la seconda');
  assert.deepEqual([app.ran, app.turn().outcome, app.shown.times], [[], 'Look at it first: it is in front of you now. Then say it again.', 1]);
  app.immediate.listInSight(id + 7, 1, true);
  await app.say('la seconda');
  assert.equal(app.shown.times, 2, 'another list');
  t.mock.timers.tick(60_000);
  const list = app.immediate.turns().find((turn) => turn.id === id);
  assert.deepEqual([list.card, list.outcome], [null, 'There was no answer in time: nothing was chosen.']);
  await app.say('la seconda');
  await app.immediate.pick(id, 2);
  assert.deepEqual([app.turn().state, app.ran], ['unknown', []]);
});

test('an answer that does not count leaves the list as it was: it is not to be looked at again, and is kept however many come', async (t) => {
  clock(t);
  const app = talkingTo();
  await app.say('apri il progetto Girasoli', 'name');
  const list = app.turn();
  app.read(t);
  for (let time = 0; time < 6; time++) await app.say('sì', 'name');
  assert.deepEqual([app.ran, app.turn().state, app.immediate.turns().length], [[], 'asks', 6]);
  assert.deepEqual(app.immediate.turns()[0], list);
  await app.say('sì', 'hand');
  assert.deepEqual([app.ran.length, told(app.turn())], [1, ['sì', 'Go to Girasole', 'Done.', 'done']]);
  assert.equal(app.immediate.turns().length, 5, 'once it is chosen from, it goes as any other');
});

test('what comes of a line that is clicked is the last thing there is to see, whatever was said after the list', async (t) => {
  clock(t);
  const app = talkingTo();
  await app.say('vai alla sessione login');
  const { id } = app.turn();
  await app.say('la prima', 'hand', 999_000);
  await app.immediate.pick(id, 7);
  assert.notEqual(app.turn().id, id, 'a line it has not');
  await app.immediate.pick(id, 2);
  assert.deepEqual([app.turn().id, told(app.turn())], [id, ['vai alla sessione login', 'Go to Login test', 'Done.', 'done']]);
  assert.equal(app.immediate.turns().length, 2);
});

test('after the computer slept, a list whose minute is over is not chosen from, though its timer is late', async (t) => {
  clock(t);
  const app = talkingTo();
  await app.say('vai alla sessione login');
  const { id } = app.turn();
  t.mock.timers.setTime(1_060_000);
  await app.immediate.pick(id, 1);
  await app.say('la prima');
  assert.deepEqual(app.ran, []);
});
