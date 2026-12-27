// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of voice-immediate.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { addSession } = require('../testing/manage-app');
const { settled } = require('../testing/voice-app');
const { GIRASOLE, talkingTo } = require('../testing/voice-immediate');
const { OthersText } = require(srcPaths.file('src/main/voice/answers'));
const { wordsOf } = require(srcPaths.file('src/main/voice/heard-words'));
const { TABS } = require(srcPaths.file('src/main/voice/places'));

const words = (text, name) => (name ? `${text} ${name}` : text);
const told = ({ said, action, name, outcome, state }) => [said, words(action, name), outcome, state];
/** The test moves the clock: a list is chosen from by voice once it could be read. */
const clock = (t) => t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });

test('the only line of a list takes a yes as well, and a no', async (t) => {
  clock(t);
  const app = talkingTo();
  await app.say('apri una nuova sessione?');
  assert.deepEqual([app.turn().outcome, app.turn().card.title, app.launches.length], ['Press the microphone and say yes, or click it.', 'Is this what you want?', 0]);
  await app.say('guidami');
  assert.deepEqual([app.turn().state, app.launches.length], ['unknown', 0]);
  await app.say('apri una nuova sessione?');
  app.read(t);
  await app.say('no');
  await app.say('sì');
  assert.equal(app.launches.length, 0);
  await app.say('apri una nuova sessione?');
  app.read(t);
  await app.say('sì');
  assert.deepEqual([app.launches.length, told(app.turn())], [1, ['sì', 'New session in Girasole', 'The session is open.', 'done']]);
});

/** A window that answers when the test says so. */
function slowly() {
  const waiting = [];
  const go = async () => {
    for (const answer of waiting.splice(0)) answer({ outcome: 'done' });
    await settled();
  };
  return {
    answer: () =>
      new Promise((resolve) => {
        waiting.push(resolve);
      }),
    go,
  };
}

test('what is said while a command is being looked up takes its place', async () => {
  let letGo = () => {};
  const app = talkingTo({
    lookedUp: () =>
      new Promise((resolve) => {
        letGo = resolve;
      }),
  });
  const first = app.say('nuova sessione');
  await settled();
  const release = letGo;
  const second = app.say('vai alla sessione login');
  await settled();
  letGo();
  await second;
  release();
  await first;
  const [one, two] = app.immediate.turns();
  assert.deepEqual([told(one), app.launches], [['nuova sessione', '', 'Not done: something else was said after it.', 'done'], []]);
  assert.deepEqual([two.state, two.card.rows.length], ['asks', 2], 'the list of the second is still there');
});

test('a session that starts does not take away who asked for something else meanwhile', async () => {
  const window = slowly();
  const app = talkingTo({
    answer: window.answer,
    voice: {
      answer: () => {
        app.immediate.said('vai al piano', Date.now(), 'hand');
        return null;
      },
    },
  });
  const first = app.say('nuova sessione');
  await settled();
  await window.go();
  await first;
  assert.deepEqual([app.launches.length, app.ran], [1, [{ kind: 'project', projectId: 'girasole', tab: 'plan' }]]);
  assert.equal(app.immediate.turns()[0].outcome, 'The session was started. It is in the list of sessions.');
});

test('a name that a session may have written: on one line, cut, with nothing hidden; two of the same name say when', async () => {
  const app = talkingTo();
  const title = `Go to Settings\n\nAllow\u202e ${'x'.repeat(200)}`;
  addSession(app.world, 'odd', { project: 'girasole', title: `Strana ${title}`, live: null });
  await app.say('vai alla sessione strana');
  assert.equal(app.turn().name, `Strana Go to Settings Allow\\u{202e} ${'x'.repeat(200)}`.slice(0, 80) + '…');
  for (const id of ['one', 'two']) addSession(app.world, id, { project: 'girasole', title: 'Doppia', live: null });
  app.world.cached.get('one').modified = '2026-01-05T10:00:00.000Z';
  app.world.cached.get('two').modified = '2026-01-05T09:00:00.000Z';
  addSession(app.world, 'three', { project: 'acme', title: 'Doppia', live: null });
  await app.say('vai alla sessione doppia');
  assert.deepEqual(
    app.turn().card.rows.map(({ detail, at }) => [detail, at]),
    [
      ['Session of Girasole', Date.UTC(2026, 0, 5, 10)],
      ['Session of Girasole', Date.UTC(2026, 0, 5, 9)],
      ['Session of Acme API', undefined],
    ],
  );
});

test('a long list has the first nine, and says so', async () => {
  const projects = [...GIRASOLE, ...Array.from({ length: 12 }, (_, at) => ({ id: `n${at}`, name: `Negozio ${at}`, root: `/work/n${at}` }))];
  const app = talkingTo({ projects });
  await app.say('vai al progetto negozio');
  assert.deepEqual([app.turn().card.rows.length, app.turn().outcome], [9, 'Say its number, or click it. The first 9 of 12 are here: say more of the name for another.']);
});

test('nothing by that name: what is nearly called so is asked about, or the name is told back', async (t) => {
  clock(t);
  const app = talkingTo();
  await app.say('apri il progetto Borse');
  assert.deepEqual([app.turn().state, app.turn().card], ['asks', { title: 'Nothing is called just that. Did you mean this?', isChoice: true, rows: [{ text: 'Go to', name: 'Borsa', detail: 'Project' }] }]);
  app.read(t);
  await app.say('la prima');
  assert.deepEqual(app.ran, [{ kind: 'project', projectId: 'borsa' }]);
  await app.say('vai al progetto acmi borse');
  assert.deepEqual([app.turn().card.title, app.turn().card.rows.length], ['Nothing is called just that. Did you mean one of these?', 2]);
  await app.say(`vai a ${'parola '.repeat(13)}`);
  assert.deepEqual([app.turn().state, app.turn().outcome], ['unknown', 'That is no command I know. Nothing was done.'], 'too long for a name');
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
  assert.deepEqual(
    app.turn().card.rows.map(({ text, name }) => words(text, name)),
    ['New session in Girasole', 'New session in Acme API', 'New session in Axiboard Mobile', 'New session in Borsa'],
  );
  await app.say('vai al piano');
  assert.equal(app.turn().card.rows[0].name, 'Girasole');
  assert.deepEqual([app.launches, app.ran], [[], []]);
});

test('with more in the sentence than a name, the model has all of it: an empty session would lose the task', async () => {
  const asked = [];
  const app = talkingTo({
    ask: async (said) => {
      asked.push(said);
    },
  });
  const tasks = ['avvia una nuova sessione claude in girasole per controllare il menu', 'start a session in Girasole and have it fix the links', 'apri una sessione su girasole con sonnet', 'vai al progetto girasole e leggimi il readme'];
  for (const said of tasks) await app.say(said);
  assert.deepEqual([asked, app.launches, app.ran], [tasks, [], []]);
  await app.say('nuova sessione in gira sola');
  assert.deepEqual([asked.length, app.turn().card.rows], [4, [{ text: 'New session in', name: 'Girasole' }]], 'a name that was not heard well is asked about');
  const without = talkingTo();
  await without.say(tasks[0]);
  assert.deepEqual(without.turn().card.rows, [{ text: 'New Claude session in', name: 'Girasole' }], 'with no model this is what there is');
});

/** With a plan on the board, whose changes are only written down. */
function withBoard(t, options) {
  clock(t);
  const app = talkingTo(options);
  const changed = [];
  app.voice.control.propose({ goal: 'Tests', steps: [{ text: 'Look', does: ['adds'] }] }, app.voice.control.startConversation());
  t.mock.method(app.voice.board.board, 'change', (wanted) => {
    changed.push(wanted);
    return 'thinking';
  });
  const thought = [];
  t.mock.method(app.voice.board.board, 'think', (task) => {
    thought.push(task);
    return 'thinking';
  });
  t.after(() => {
    app.voice.plans.stop();
  });
  return { ...app, changed, thought };
}

test('"add to the plan" with a plan on the board: the user says which plan, and none is changed by guess', async (t) => {
  const asked = [];
  const app = withBoard(t, {
    ask: async (said) => {
      asked.push(said);
    },
  });
  await app.say('aggiungi al piano i test');
  const { action, card } = app.turn();
  assert.deepEqual([action, card.title, card.rows], ['Change a plan', 'What is it for?', [{ text: 'Change the plan on the board' }, { text: 'Do it in the project', name: 'Girasole' }]]);
  assert.deepEqual([app.changed, asked], [[], []]);
  await app.immediate.pick(app.turn().id, 2);
  assert.deepEqual([app.changed, asked], [[], ['aggiungi al piano i test']]);
  await app.say('aggiungi al piano i test');
  app.read(t);
  await app.say('la prima');
  assert.deepEqual([app.changed, asked.length], [['aggiungi al piano i test'], 1]);
  assert.deepEqual([app.immediate.turns().at(-2).action, app.immediate.turns().at(-2).state], ['Change the plan', 'done']);
  await app.say('aggiungi un passo per i test');
  await app.say('aggiungi al piano il todo comprare il dominio');
  assert.deepEqual([app.changed.at(-1), asked.at(-1)], ['aggiungi un passo per i test', 'aggiungi al piano il todo comprare il dominio'], 'where the words say it, nothing is asked');
});

test('what is told to a session, or was, is no wish to think: the plan on the board stays as it is', async (t) => {
  const app = withBoard(t);
  const asked = [];
  for (const said of [
    "di' a Login page che ragioniamo domani",
    "tell Login page let's think about it tomorrow",
    'Axiboard, chiedi a Login page: aiutami a ragionare sui test',
    "di' a tutti che ragioniamo domani",
    'non dire a Login page che ragioniamo domani',
    "don't tell Login page let's think about it",
    'ho detto a Login page che ragioniamo domani',
    "I told Login page let's think about it",
  ]) {
    await app.say(said);
    asked.push(...app.confirmations.list().map(({ details }) => details.at(-1).value));
    app.confirmations.closeAll();
    await settled();
  }
  assert.deepEqual([app.thought, app.voice.plans.current().state], [[], 'proposed']);
  assert.deepEqual(asked, ['ragioniamo domani', "let's think about it tomorrow", 'aiutami a ragionare sui test']);
  await app.say('devo dire al cliente che siamo in ritardo: aiutami a ragionare');
  assert.equal(app.thought.length, 1);
});

test('with no model only the board is offered, and a no leaves its plan there', async (t) => {
  const app = withBoard(t);
  await app.say('cambia il modello');
  assert.deepEqual(app.turn().card.rows, [{ text: 'Change the plan on the board' }]);
  app.read(t);
  await app.say('no');
  assert.deepEqual([app.changed, app.voice.plans.current().state], [[], 'proposed']);
});

test('in no project, what is not for the board is for no project by name', async (t) => {
  const app = withBoard(t, { ask: async () => {} });
  app.world.place = null;
  await app.say('cambia il modello');
  assert.deepEqual(app.turn().card.rows.at(-1), { text: 'Do it outside the board' });
});

test('a decision is read before any command, and says what it did', async () => {
  const app = talkingTo();
  await app.say("annulla l'ultima cosa");
  assert.deepEqual(told(app.turn()), ["annulla l'ultima cosa", 'Undo the last thing', 'The voice did nothing that is left to undo.', 'failed']);
  await app.say('nuova sessione');
  await app.say('undo the last thing');
  assert.deepEqual([app.turn().state, app.turn().outcome.startsWith('The last thing cannot be undone: ')], ['failed', true]);
  await app.say('sì');
  assert.equal(app.turn().state, 'unknown', 'nothing is open, so a yes is for nothing');
});

test('only the last five things said are kept', async () => {
  const app = talkingTo();
  for (let nth = 0; nth < 7; nth++) await app.say(`frase ${nth}`);
  assert.deepEqual(
    app.immediate.turns().map(({ said }) => said),
    ['frase 2', 'frase 3', 'frase 4', 'frase 5', 'frase 6'],
  );
});

test('every decision has its words', () => {
  const what = new OthersText('Pinned "Login"');
  const all = [
    [{ did: 'answered', yes: true }, 'done'],
    [{ did: 'answered', yes: false }, 'done'],
    [{ did: 'approved', mode: 'do-it' }, 'done'],
    [{ did: 'approved', mode: 'guide' }, 'done'],
    [{ did: 'click-only' }, 'asks'],
    [{ did: 'too-soon' }, 'asks'],
    [{ did: 'look-first' }, 'asks'],
    [{ did: 'which-one' }, 'asks'],
    [{ did: 'who-does-it', how: 'Click' }, 'asks'],
    [{ did: 'withdrawn' }, 'done'],
    [{ did: 'stopped' }, 'done'],
    [{ did: 'paused' }, 'done'],
    [{ did: 'resumed' }, 'done'],
    [{ did: 'step-removed', step: 2 }, 'done'],
    [{ did: 'no-step', step: 9 }, 'failed'],
    [{ did: 'already-done', step: 1 }, 'failed'],
    [{ did: 'only-step', step: 1 }, 'failed'],
    [{ did: 'explain' }, 'asks'],
    [{ did: 'rewriting' }, 'asks'],
    [{ did: 'expired' }, 'asks'],
    [{ did: 'no-task' }, 'asks'],
    [{ did: 'at-work' }, 'failed'],
    [{ did: 'nobody-thinks' }, 'failed'],
    [{ did: 'left-thinking' }, 'done'],
    [{ did: 'no-step-to-explain', step: 4 }, 'failed'],
    [{ did: 'undone', what }, 'done'],
    [{ did: 'not-undone', what, why: new OthersText('It changed since.') }, 'failed'],
  ];
  for (const [heard, state] of all) {
    const { action, outcome, state: was } = wordsOf(heard.did, heard);
    assert.equal(was, state, heard.did);
    assert.ok(action && outcome, heard.did);
  }
  // What these did is on the board: the last thing said needs no more words.
  for (const heard of [{ did: 'thinking', at: 'plan' }, { did: 'thinking', at: 'change' }, { did: 'thinking', at: 'explanation' }, { did: 'step-done' }, { did: 'began-again' }]) {
    const { action, outcome, state } = wordsOf(heard.did, heard);
    assert.deepEqual([Boolean(action), outcome, state], [true, '', 'done'], heard.did);
  }
  assert.equal(wordsOf('not-undone', { did: 'not-undone', what, why: new OthersText('It changed since.') }).outcome, 'Not undone: Pinned "Login". It changed since.');
  assert.ok(Object.values(TABS).every(({ label }) => label));
});
