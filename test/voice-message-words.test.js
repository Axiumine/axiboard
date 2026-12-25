// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user wants told to a session, read without a model: which session,
// by the names there are, and the message in their own words.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { likeness } = require(srcPaths.file('src/main/voice/names'));
const { messageIn } = require(srcPaths.file('src/main/voice/message-words'));

const SESSIONS = ['Menu', 'Login page', 'Login tests', 'Migrazione database', 'Traduzioni app', 'Fix for the cart', 'Read me first'];
const looks = [];
/** The search of the app, over these names (find.ts). */
const finder = {
  find: async (look) => {
    looks.push(look);
    const found = { same: [], part: [], near: [] };
    for (const name of SESSIONS) {
      const likes = look.names.map(said => likeness(said, name));
      const best = ['same', 'part', 'near'].find(like => likes.includes(like));
      if (best) found[best].push({ name });
    }
    return found;
  },
};
const read = said => messageIn(said, finder);
/** The sentences that are not read as they should. */
async function others(cases) {
  const wrong = [];
  for (const [said, session, text] of cases) {
    const message = await read(said);
    if (message?.session !== session || message?.text !== text) wrong.push([said, message]);
  }
  return wrong;
}

test('something to tell a session, in Italian and in English', async () => {
  assert.deepEqual(await others([
    ['di\' a Menu di controllare anche il logout', 'menu', 'Controllare anche il logout'],
    ['Dì alla sessione delle traduzioni di aggiungere anche il tedesco.', 'traduzioni', 'Aggiungere anche il tedesco.'],
    ['Axiboard, per favore scrivi a Menu che va bene il verde', 'menu', 'Va bene il verde'],
    ['puoi dire alla migrazione del database di fermarsi alla tabella Ordini?', 'migrazione database', 'Fermarsi alla tabella Ordini'],
    ['rispondi a menu di sì', 'menu', 'Sì'],
    ['manda un messaggio a Menu: di\' pure quando hai finito', 'menu', 'Di\' pure quando hai finito'],
    ['tell the menu one to also check the logout', 'menu', 'Also check the logout'],
    ['Write to the login page session: do not delete the old results', 'login page', 'Do not delete the old results'],
    ['could you tell Menu that green is fine', 'menu', 'Green is fine'],
    ['tell fix for the cart to go ahead', 'fix for the cart', 'Go ahead'],
    ['tell menu go ahead', 'menu', 'Go ahead'],
  ]), []);
});

test('something to ask a session is a question', async () => {
  assert.deepEqual(await others([
    ['chiedi alla migrazione del database a che tabella è arrivata', 'migrazione database', 'A che tabella è arrivata?'],
    ['Chiedi a Menu se può aggiungere il tedesco.', 'menu', 'Può aggiungere il tedesco?'],
    ['chiedi a Menu: quanto manca?', 'menu', 'Quanto manca?'],
    ['chiedi a menu di rifare i test', 'menu', 'Rifare i test'],
    ['ask the login page session how long they take now', 'login page', 'How long they take now?'],
    ['ask Menu whether the tests pass', 'menu', 'The tests pass?'],
    ['ask menu to try again', 'menu', 'Try again'],
  ]), []);
});

test('part of a name is one only where the words say that it ends there: the user chooses among several', async () => {
  assert.deepEqual(await others([
    ['di\' a login di fermarsi', 'login', 'Fermarsi'],
    ['tell login, stop there', 'login', 'Stop there'],
    ['tell login page to stop', 'login page', 'Stop'],
    ['tell login stop there', undefined, undefined],
  ]), []);
});

test('what has no session by that name, or nothing to tell it, is for the model', async () => {
  const nothing = [
    'di\' a Giovanni di chiamare', 'tell the build to stop', 'di\' a Menu', 'tell menu to', 'chiedi alla sessione di fermarsi', 'di\' alla migrazione del', 'tell the session to stop', 'di\' a Menu di aggiungere...',
    'non dire a Menu di fermarsi', 'apri Menu', 'che cosa ha detto Menu', 'write tests for the login page', '', 'di',
  ];
  assert.deepEqual(await others(nothing.map(said => [said, undefined, undefined])), []);
  looks.length = 0;
  for (const said of ['tell me when the menu is done', 'tell it to stop', 'chiedi a lui se ha finito', 'dimmi quando menu ha finito', 'vai al piano']) assert.equal(await read(said), null, said);
  assert.deepEqual(looks, [], 'nothing is looked for');
});
