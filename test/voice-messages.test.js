// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is told to a session, or asked of it, by its name: from what was said to the question the user gets, by the
// way everything said takes, as what is heard first may take a sentence for its own.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { addSession } = require('../testing/manage-app');
const { fakeListening, settled } = require('../testing/voice-app');
const { talkingTo } = require('../testing/voice-immediate');

const told = ({ said, action, name, outcome, state }) => [said, `${action} ${name}`, outcome, state];
/** The test moves the clock: a list is chosen from by voice once it could be read. */
const clock = (t) => t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });

test('a message for a session needs no model: it is sent as it was said, after a yes', async (t) => {
  clock(t);
  const app = talkingTo();
  await app.say("di' a Correggi il parser di fermarsi ai numeri");
  assert.deepEqual(told(app.turn()), ["di' a Correggi il parser di fermarsi ai numeri", 'Write to the session Correggi il parser', 'It waits for your answer: the question is on the screen.', 'asks']);
  const [question] = app.confirmations.list();
  assert.deepEqual([question.title, question.answers, question.details.at(-1)], ['Send a message to a session', 'voice-or-click', { label: 'Message', value: 'fermarsi ai numeri' }]);
  assert.deepEqual(app.sent, []);
  app.confirmations.answer(question.id, true);
  await settled();
  await settled();
  assert.deepEqual([app.sent, app.turn().outcome], [[['parser', 'fermarsi ai numeri']], 'The message was sent.']);
});

test('a message for one of several sessions: the user says which, and is asked about that one', async (t) => {
  clock(t);
  const app = talkingTo();
  await app.say('chiedi a login se ha finito');
  assert.deepEqual([app.turn().card.title, app.turn().card.rows.map(({ name }) => name)], ['Which one?', ['Login page', 'Login test']]);
  assert.deepEqual(app.confirmations.list(), []);
  await app.immediate.pick(app.turn().id, 2);
  const [{ id, details }] = app.confirmations.list();
  assert.deepEqual([details[0].value, details.at(-1).value], ['"Login test"', 'ha finito?']);
  app.confirmations.answer(id, false);
  await settled();
  await settled();
  assert.deepEqual([app.sent, app.turn().outcome], [[], 'You said no: nothing was done.']);
});

/** What a sentence comes to, with these sessions open: who the user is asked about and what would be sent, or what they choose from. */
async function heardWith(t, titles, said, inFront = undefined) {
  clock(t);
  const app = talkingTo();
  if (inFront) app.world.place = inFront;
  app.world.rows.clear();
  titles.forEach((title, at) => {
    addSession(app.world, `s${at}`, { project: 'girasole', title, live: {} });
  });
  await app.say(said);
  const [question] = app.confirmations.list();
  const { card, outcome } = app.turn();
  app.confirmations.closeAll();
  await settled();
  t.mock.timers.reset();
  if (question) return [question.details[0].value, question.details.at(-1).value];
  return card ? card.rows.map(({ name, detail }) => [name, detail]) : outcome;
}
/** The sentences that do not come to what they should. */
async function wrongWith(t, titles, cases) {
  const wrong = [];
  for (const [said, ...expected] of cases) {
    const came = await heardWith(t, titles, said);
    if (JSON.stringify(came) !== JSON.stringify(expected)) wrong.push([said, came]);
  }
  return wrong;
}
/** As a session is called by its first prompt: with the name of another in it. */
const LONG = 'Login flow is broken on Menu';

test('a whole name that ends there comes before part of a longer one, and loses no word', async (t) => {
  assert.deepEqual(
    await wrongWith(
      t,
      ['Menu', LONG, 'Correggi il menu che non si apre'],
      [
        ['tell Menu, the login is broken, check it', '"Menu"', 'the login is broken, check it'],
        ['tell Menu: the login is broken, check it', '"Menu"', 'the login is broken, check it'],
        ['tell Menu that the login is broken, check it', '"Menu"', 'the login is broken, check it'],
        ['ask Menu, is the login flow broken on it', '"Menu"', 'is the login flow broken on it?'],
        ["di' a Menu che non si apre, guarda", '"Menu"', 'non si apre, guarda'],
        ['tell Menu to stop', '"Menu"', 'stop'],
        ['Tell Menu. Check the login.', '"Menu"', 'Check the login.'],
      ],
    ),
    [],
  );
  assert.deepEqual(
    await wrongWith(
      t,
      [LONG],
      [
        ['tell Menu, the login is broken, check it', `"${LONG}"`, 'the login is broken, check it'],
        ['tell login flow is broken on menu to stop', `"${LONG}"`, 'stop'],
      ],
    ),
    [],
    'part of its name, and the message is whole',
  );
});

test('where two sessions may be meant, the user is asked which, with what each would get', async (t) => {
  const where = (text) => `Session of Girasole, running: “${text}”`;
  assert.deepEqual(
    await wrongWith(
      t,
      ['Menu', LONG, 'Menu to do'],
      [
        ['tell Menu the login is broken, check it', ['Menu', where('the login is broken, check it')], [LONG, where('check it')]],
        ['tell menu to do the tests', ['Menu to do', where('the tests')], ['Menu', where('do the tests')]],
      ],
    ),
    [],
  );
  assert.deepEqual(
    await wrongWith(
      t,
      ['Menu', 'Menu test', 'Run that test'],
      [
        ['tell Menu test the build is red', '"Menu test"', 'the build is red'],
        ['tell Menu test to stop', '"Menu test"', 'stop'],
        ['tell run that test to stop', '"Run that test"', 'stop'],
        ['tell run that test now stop', '"Run that test"', 'now stop'],
        ['tell the menu session, it is late', '"Menu"', 'it is late'],
      ],
    ),
    [],
    'all of a longer name was said',
  );
});

test('the user picks one of the two, and is then asked about that message', async (t) => {
  clock(t);
  const app = talkingTo();
  for (const title of ['Menu', LONG]) addSession(app.world, title, { project: 'girasole', title, live: {} });
  await app.say('tell Menu the login is broken, check it');
  assert.equal(app.turn().card.title, 'Which session is it for?');
  await app.immediate.pick(app.turn().id, 1);
  const [{ id, details }] = app.confirmations.list();
  assert.deepEqual([details[0].value, details.at(-1).value], ['"Menu"', 'the login is broken, check it']);
  app.confirmations.answer(id, true);
  await settled();
  await settled();
  assert.deepEqual(app.sent, [['Menu', 'the login is broken, check it']]);
});

test('a message is what was said, from its first sign to its last', async (t) => {
  assert.deepEqual(
    await wrongWith(
      t,
      ['Menu'],
      [
        ['tell Menu -1 is the exit code', '"Menu"', '-1 is the exit code'],
        ['tell Menu that .env is missing', '"Menu"', '.env is missing'],
        ['tell Menu that --force is not allowed', '"Menu"', '--force is not allowed'],
        ['tell Menu "go on"', '"Menu"', '"go on"'],
        ['tell Menu npm ci fails', '"Menu"', 'npm ci fails'],
        ['manda a Menu un messaggio: ciao', '"Menu"', 'ciao'],
        ['scrivi a Menu un messaggio che dice: ciao', '"Menu"', 'ciao'],
        ['scrivi a Menu un messaggio di benvenuto', '"Menu"', 'un messaggio di benvenuto'],
        ['chiedi a Menu: se non va, fermati', '"Menu"', 'se non va, fermati'],
        ['chiedi a Menu se non va, fermati', '"Menu"', 'se non va, fermati'],
        ['chiedi a Menu se i test passano', '"Menu"', 'i test passano?'],
      ],
    ),
    [],
  );
  for (const said of ['tell Menu /clear', "di' a Menu !ls", 'tell Menu: # remember this']) assert.match(await heardWith(t, ['Menu'], said), /^Nothing was written: a text that begins with a sign is a command/, said);
});

test('what only announces a message is not sent with it', async (t) => {
  assert.deepEqual(
    await wrongWith(
      t,
      ['Menu'],
      [
        ['send a message to Menu saying hi', '"Menu"', 'hi'],
        ['manda a Menu il messaggio ciao', '"Menu"', 'ciao'],
        ['manda a Menu il messaggio seguente: ciao', '"Menu"', 'ciao'],
        ['scrivi a Menu il messaggio di benvenuto', '"Menu"', 'il messaggio di benvenuto'],
        ['tell Menu the message queue is stuck', '"Menu"', 'the message queue is stuck'],
        ["di' a Menu il messaggio è arrivato", '"Menu"', 'il messaggio è arrivato'],
      ],
    ),
    [],
  );
});

test('with only the name of a session after the verb, the user is asked what to say', async (t) => {
  const names = ['Menu', 'Menu bar', 'Menu che non si apre', 'Deploy', 'Deploy'];
  for (const [said, name] of [
    ['tell Menu bar', 'Menu bar'],
    ['tell Menu', 'Menu'],
    ["di' a Menu che non si apre", 'Menu che non si apre'],
    ['chiedi alla sessione Menu', 'Menu'],
    ['tell Deploy', 'Deploy'],
    ['manda a Menu un messaggio', 'Menu'],
    ['chiedi a Menu se', 'Menu'],
    ['tell Menu bar that', 'Menu bar'],
  ])
    assert.equal(await heardWith(t, names, said), `What do you want to say to “${name}”? Say it in the same sentence, after the name. Nothing was sent.`, said);
  assert.deepEqual(
    await wrongWith(t, names, [
      ['tell Menu bar is broken', '"Menu bar"', 'is broken'],
      ['tell Menu that the bar is broken', '"Menu"', 'the bar is broken'],
    ]),
    [],
  );
  assert.match(await heardWith(t, ['Login page'], 'tell login'), /no command I know/, 'part of a name is no name');
});

/** After the yes to a message: the window that has the terminal has not said what is there. `answer`: it says so. */
async function lookingAgain(t, options = {}) {
  clock(t);
  let looks = 0;
  const window = Promise.withResolvers();
  const inTerminal = () => {
    looks += 1;
    return looks === 1 ? Promise.resolve({ ok: true }) : window.promise;
  };
  const app = talkingTo({ ...options, voice: { listening: { ...fakeListening().listening, inTerminal } } });
  await app.say("di' a Correggi il parser di fermarsi");
  app.confirmations.answer(app.confirmations.list()[0].id, true);
  await settled();
  const seen = () => {
    const { state, outcome, isThinking } = app.immediate.turns()[0];
    return [state, outcome, isThinking];
  };
  assert.deepEqual([seen(), app.sent], [['working', 'Looking at its terminal…', true], []]);
  return {
    ...app,
    seen,
    answer: async (said) => {
      window.resolve(said);
      await settled();
      await settled();
    },
  };
}

test('after the yes the user sees that the terminal is looked at, whatever they say next, and then how it ended', async (t) => {
  const app = await lookingAgain(t);
  await app.say('una frase qualunque');
  await app.answer({ ok: true });
  assert.deepEqual([app.seen(), app.sent], [['done', 'The message was sent.', false], [['parser', 'fermarsi']]]);
});

test('a stop while the terminal is looked at ends it there: nothing is sent, even when the window answers later', async (t) => {
  for (const stop of [
    (app) => {
      app.immediate.stopThinking();
      return settled();
    },
    (app) => app.say('stop'),
  ]) {
    const app = await lookingAgain(t);
    await stop(app);
    await settled();
    await settled();
    assert.deepEqual(app.seen(), ['failed', 'Stopped: nothing was done.', false]);
    await app.answer({ ok: true });
    assert.deepEqual([app.seen()[0], app.sent], ['failed', []]);
    t.mock.timers.reset();
  }
});

test('the line that is chosen is of that session, whoever has its name by then', async (t) => {
  clock(t);
  const app = talkingTo();
  for (const title of ['Menu', LONG]) addSession(app.world, title, { project: 'girasole', title, live: {} });
  await app.say('tell Menu the login is broken, check it');
  // While the user reads, the first is called otherwise, and another takes its name.
  app.world.rows.clear();
  for (const [id, title] of [
    ['Menu', 'Header'],
    ['other', 'Menu'],
    [LONG, LONG],
  ])
    addSession(app.world, id, { project: 'girasole', title, live: {} });
  await app.immediate.pick(app.turn().id, 1);
  const [{ id, details }] = app.confirmations.list();
  assert.equal(details[0].value, '"Header"');
  app.confirmations.answer(id, true);
  await settled();
  await settled();
  assert.deepEqual(app.sent, [['Menu', 'the login is broken, check it']]);
});

test('"this session" is the one in front, and no name', async (t) => {
  const names = ['Header', 'Fix this bug', 'Questa pagina', 'Corrente alternata'];
  const inFront = { projectId: 'girasole', sessionId: 's0' };
  for (const [said, text] of [
    ['tell this session to stop', 'stop'],
    ["di' a questa sessione di fermarsi", 'fermarsi'],
    ['tell this one that it is late', 'it is late'],
    ['chiedi alla sessione corrente se ha finito', 'ha finito?'],
  ])
    assert.deepEqual(await heardWith(t, names, said, inFront), ['"Header"', text], said);
  assert.match(await heardWith(t, names, 'tell this session to stop', { projectId: 'girasole', sessionId: null }), /^No session is in front/);
  assert.match(await heardWith(t, names, 'tell this session', inFront), /^What do you want to say to “this session”\?/);
});

test('a message for a name no session has is for the model, and with none nothing is done', async () => {
  const asked = [];
  const app = talkingTo({
    ask: async (said) => {
      asked.push(said);
    },
  });
  await app.say("di' a Giovanni di chiamare");
  assert.deepEqual([asked, app.sent], [["di' a Giovanni di chiamare"], []]);
  const without = talkingTo();
  await without.say("di' a Giovanni di chiamare");
  assert.deepEqual([without.turn().state, without.turn().outcome], ['unknown', 'That is no command I know. Nothing was done.']);
});
