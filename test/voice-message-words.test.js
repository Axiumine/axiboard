// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user wants told to a session, read without a model: which session,
// by the names there are, and the message in their own words.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { likeness } = require(srcPaths.file('src/main/voice/names'));
const { messageToSession } = require(srcPaths.file('src/main/voice/message-words'));

const SESSIONS = ['Menu', 'Login page', 'Login tests', 'Migrazione database', 'Traduzioni app', 'Fix for the cart', 'Read me first'];
const looks = [];
/** The search of the app, over these names (find.ts). */
const finder = {
  find: async (look) => {
    looks.push(look);
    const found = { same: [], part: [], near: [] };
    for (const name of SESSIONS) {
      const likes = look.names.map((said) => likeness(said, name));
      const best = ['same', 'part', 'near'].find((like) => likes.includes(like));
      if (best) found[best].push({ name, id: name, where: 'Session' });
    }
    return found;
  },
};
const read = (said) => messageToSession(said, finder);
/** The sentences that are not read as they should. */
async function others(cases) {
  const wrong = [];
  for (const [said, session, text] of cases) {
    const told = await read(said);
    const { message } = told ?? {};
    if ((told && told.is !== 'message') || message?.session !== session || message?.text !== text) wrong.push([said, told]);
  }
  return wrong;
}

test('something to tell a session, in Italian and in English', async () => {
  assert.deepEqual(
    await others([
      ["di' a Menu di controllare anche il logout", 'menu', 'controllare anche il logout'],
      ['Dì alla sessione delle traduzioni di aggiungere anche il tedesco.', 'traduzioni', 'aggiungere anche il tedesco.'],
      ['Axiboard, per favore scrivi a Menu che va bene il verde', 'menu', 'va bene il verde'],
      ['puoi dire alla migrazione del database di fermarsi alla tabella Ordini?', 'migrazione database', 'fermarsi alla tabella Ordini'],
      ['rispondi a menu di sì', 'menu', 'sì'],
      ["manda un messaggio a Menu: di' pure quando hai finito", 'menu', "di' pure quando hai finito"],
      ['tell the menu one to also check the logout', 'menu', 'also check the logout'],
      ['Write to the login page session: do not delete the old results', 'login page', 'do not delete the old results'],
      ['could you tell Menu that green is fine', 'menu', 'green is fine'],
      ['tell fix for the cart to go ahead', 'fix for the cart', 'go ahead'],
      ['tell menu go ahead', 'menu', 'go ahead'],
    ]),
    [],
  );
});

test('something to ask a session is a question', async () => {
  assert.deepEqual(
    await others([
      ['chiedi alla migrazione del database a che tabella è arrivata', 'migrazione database', 'a che tabella è arrivata?'],
      ['Chiedi a Menu se può aggiungere il tedesco.', 'menu', 'può aggiungere il tedesco?'],
      ['chiedi a Menu: quanto manca?', 'menu', 'quanto manca?'],
      ['chiedi a menu di rifare i test', 'menu', 'rifare i test'],
      ['ask the login page session how long they take now', 'login page', 'how long they take now?'],
      ['ask Menu whether the tests pass', 'menu', 'the tests pass?'],
      ['ask menu to try again', 'menu', 'try again'],
    ]),
    [],
  );
});

test('part of a name is one only where the words say that it ends there: the user chooses among several', async () => {
  assert.deepEqual(
    await others([
      ["di' a login di fermarsi", 'login', 'fermarsi'],
      ['tell login, stop there', 'login', 'stop there'],
      ['tell login page to stop', 'login page', 'stop'],
      ['tell login stop there', undefined, undefined],
    ]),
    [],
  );
  assert.deepEqual(await read('tell login page to stop'), { is: 'message', message: { session: 'login page', id: 'Login page', text: 'stop' } });
  assert.deepEqual(await read('tell login to stop'), { is: 'message', message: { session: 'login', text: 'stop' } }, 'which one is asked by the tool');
  const line = (name, text, session) => ({ name, where: `Session: “${text}”`, message: { session, id: name, text } });
  assert.deepEqual(await read('tell login, tests are red'), { is: 'several', choices: [line('Login tests', 'are red', 'login tests'), line('Login tests', 'tests are red', 'login'), line('Login page', 'tests are red', 'login')] });
});

test('what has no session by that name is for the model', async () => {
  const nothing = ["di' a Giovanni di chiamare", 'tell the build to stop', 'chiedi alla sessione di fermarsi', "di' alla migrazione del", 'tell the session to stop', "di' a Menu di aggiungere...", 'non dire a Menu di fermarsi', 'apri Menu', 'che cosa ha detto Menu', 'write tests for the login page', '', 'di'];
  assert.deepEqual(await others(nothing.map((said) => [said, undefined, undefined])), []);
  looks.length = 0;
  for (const said of ['tell me when the menu is done', 'tell it to stop', 'chiedi a lui se ha finito', 'dimmi quando menu ha finito', 'vai al piano']) assert.equal(await read(said), null, said);
  assert.deepEqual(looks, [], 'nothing is looked for');
});

test('a name goes on after a small word, and what only announces a message is not sent', async () => {
  assert.deepEqual(
    await others([
      ["di' alla migrazione di database che va bene", 'migrazione database', 'va bene'],
      ["di' a traduzioni un messaggio: bravo", 'traduzioni', 'bravo'],
      ['tell login page a message that says well done', 'login page', 'well done'],
      ['tell the menu session, it is late', 'menu', 'it is late'],
      ['tell menu session is broken', 'menu', 'is broken'],
    ]),
    [],
  );
  for (const said of ['tell menu a message', "di' a Menu", 'tell menu to']) assert.deepEqual(await read(said), { is: 'no-text', name: 'Menu' }, said);
});
