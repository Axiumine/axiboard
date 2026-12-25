// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is told to a session, or asked of it, by its name: from what was said to the question the user gets, by the
// way everything said takes, as what is heard first may take a sentence for its own.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { addSession } = require('../testing/manage-app');
const { settled } = require('../testing/voice-app');
const { talkingTo } = require('../testing/voice-immediate');

const told = ({ said, action, name, outcome, state }) => [said, `${action} ${name}`, outcome, state];
/** The test moves the clock: a list is chosen from by voice once it could be read. */
const clock = t => t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });

test('a message for a session needs no model: it is sent as it was said, after a yes', async (t) => {
  clock(t);
  const app = talkingTo();
  await app.say('di\' a Correggi il parser di fermarsi ai numeri');
  assert.deepEqual(told(app.turn()), ['di\' a Correggi il parser di fermarsi ai numeri', 'Write to the session Correggi il parser', 'It waits for your answer: the question is on the screen.', 'asks']);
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
async function heardWith(t, titles, said) {
  clock(t);
  const app = talkingTo();
  app.world.rows.clear();
  titles.forEach((title, at) => { addSession(app.world, `s${at}`, { project: 'girasole', title, live: {} }); });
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
  assert.deepEqual(await wrongWith(t, ['Menu', LONG, 'Correggi il menu che non si apre'], [
    ['tell Menu, the login is broken, check it', '"Menu"', 'the login is broken, check it'],
    ['tell Menu: the login is broken, check it', '"Menu"', 'the login is broken, check it'],
    ['tell Menu that the login is broken, check it', '"Menu"', 'the login is broken, check it'],
    ['ask Menu, is the login flow broken on it', '"Menu"', 'is the login flow broken on it?'],
    ['di\' a Menu che non si apre, guarda', '"Menu"', 'non si apre, guarda'],
    ['tell Menu to stop', '"Menu"', 'stop'],
    ['Tell Menu. Check the login.', '"Menu"', 'Check the login.'],
  ]), []);
  assert.deepEqual(await wrongWith(t, [LONG], [
    ['tell Menu, the login is broken, check it', `"${LONG}"`, 'the login is broken, check it'],
    ['tell login flow is broken on menu to stop', `"${LONG}"`, 'stop'],
  ]), [], 'part of its name, and the message is whole');
});

test('where two sessions may be meant, the user is asked which, with what each would get', async (t) => {
  assert.deepEqual(await wrongWith(t, ['Menu', LONG, 'Menu to do'], [
    ['tell Menu the login is broken, check it', ['Menu', '“the login is broken, check it”'], [LONG, '“check it”']],
    ['tell menu to do the tests', ['Menu to do', '“the tests”'], ['Menu', '“do the tests”']],
  ]), []);
  assert.deepEqual(await wrongWith(t, ['Menu', 'Menu test', 'Run that test'], [
    ['tell Menu test the build is red', '"Menu test"', 'the build is red'],
    ['tell Menu test to stop', '"Menu test"', 'stop'],
    ['tell run that test to stop', '"Run that test"', 'stop'],
    ['tell run that test now stop', '"Run that test"', 'now stop'],
    ['tell the menu session, it is late', '"Menu"', 'it is late'],
  ]), [], 'all of a longer name was said');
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
  assert.deepEqual(await wrongWith(t, ['Menu'], [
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
  ]), []);
  for (const said of ['tell Menu /clear', 'di\' a Menu !ls', 'tell Menu: # remember this']) assert.match(await heardWith(t, ['Menu'], said), /^Nothing was written: a text that begins with a sign is a command/, said);
  assert.match(await heardWith(t, ['Menu'], 'manda a Menu un messaggio'), /no command I know/);
});

test('"this session" is the one in front, which no name is: it is for the model', async (t) => {
  for (const said of ['tell this session to stop', 'di\' a questa sessione di fermarsi', 'tell this one to stop', 'chiedi alla sessione corrente se ha finito']) {
    assert.match(await heardWith(t, ['Fix this bug', 'Questa pagina', 'Corrente alternata'], said), /no command I know/, said);
  }
});

test('a message for a name no session has is for the model, and with none nothing is done', async () => {
  const asked = [];
  const app = talkingTo({ ask: async (said) => { asked.push(said); } });
  await app.say('di\' a Giovanni di chiamare');
  assert.deepEqual([asked, app.sent], [['di\' a Giovanni di chiamare'], []]);
  const without = talkingTo();
  await without.say('di\' a Giovanni di chiamare');
  assert.deepEqual([without.turn().state, without.turn().outcome], ['unknown', 'That is no command I know. Nothing was done.']);
});
