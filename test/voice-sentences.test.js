// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a sentence does without a model, for each one of
// fixtures/voice-sentences.txt; and with projects whose names look like commands.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { GIRASOLE, talkingTo } = require('../testing/voice-immediate');

/** The sentences of a part of the file, with what is after the arrow. */
function sentences(part) {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures/voice-sentences.txt'), 'utf8');
  const lines = text
    .split('\n## ')
    .find((each) => each.startsWith(`${part}\n`))
    .split('\n')
    .slice(1);
  return lines.filter((line) => line && !line.startsWith('#')).map((line) => line.split(' => '));
}

const named = (text, name) => (name ? `${text} ${name}` : text);

/** What a sentence did, as the file writes it: '' for nothing. */
async function done(said, given) {
  const app = talkingTo(given);
  await app.say(said);
  const turn = app.turn();
  const choices = turn.card?.rows.map(({ text, name }) => named(text, name)) ?? [];
  if (choices.length) return app.ran.length || app.launches.length ? 'it did something, and asked' : `? ${choices.join(' | ')}`;
  assert.equal(app.ran.length > 0, turn.state === 'done', said);
  return turn.state === 'done' ? named(turn.action, turn.name) : '';
}

for (const [part, least] of [
  ['Commands', 60],
  ['Asked', 4],
  ['Nothing', 40],
]) {
  test(`${part}: every sentence of the file`, async () => {
    const all = sentences(part);
    assert.ok(all.length >= least, `${all.length} sentences`);
    const wrong = [];
    for (const [said, expected = ''] of all) {
      const was = await done(said);
      if (was !== expected) wrong.push(`${said} => ${was} (and not ${expected || 'nothing'})`);
    }
    assert.deepEqual(wrong, []);
  });
}

test('a project whose name looks like a command: the user is asked, unless the words can only be its name', async () => {
  const names = ['Piano', 'Impostazioni', 'Nuova sessione', 'Notifications', 'Codex', 'Prova con Claude', 'Apri', 'Sessione successiva'];
  const projects = withThese(...names);
  const expected = {
    'Vai al piano': '? Open Plan of Girasole | Go to Piano',
    'Vai al progetto Piano': 'Go to Piano',
    'Apri il piano di Piano': 'Open Plan of Piano',
    'Apri le impostazioni': '? Open Settings | Go to Impostazioni',
    'Show the notifications': '? Open Notifications | Go to Notifications',
    'Nuova sessione': 'New session in Girasole',
    'Apri una nuova sessione': 'New session in Girasole',
    'Vai al progetto Nuova sessione': 'Go to Nuova sessione',
    'Nuova sessione in Nuova sessione': 'New session in Nuova sessione',
    'Nuova sessione nel progetto Codex': 'New session in Codex',
    'Nuova sessione in Codex': '? New Codex session in Girasole | New session in Codex',
    'Nuova sessione Codex in Codex': 'New Codex session in Codex',
    'Nuova sessione in Prova con Claude': 'New session in Prova con Claude',
    'Vai ad Apri': 'Go to Apri',
    'Vai alla sessione successiva': '? Open Next session | Go to Sessione successiva',
  };
  await each(expected, projects);
});

/** Every sentence does what is expected of it, with the projects of these names besides those of the file. */
async function each(expected, projects) {
  const was = {};
  for (const said of Object.keys(expected)) was[said] = await done(said, { projects });
  assert.deepEqual(was, expected);
}
const withThese = (...names) => [...GIRASOLE, ...names.map((name) => ({ id: name, name, root: `/work/${name}` }))];

test('a name that has the words said around a request: it is looked for as it was said, before they are taken off', async () => {
  await each(
    {
      'Apri una nuova sessione Axiboard': 'New session in Axiboard',
      'Axiboard, apri una nuova sessione': 'New session in Girasole',
      'Axiboard, apri una nuova sessione in Axiboard': 'New session in Axiboard',
      'Apri una nuova sessione in Axiboard': 'New session in Axiboard',
      'Apri una nuova sessione in axi board': 'New session in Axiboard',
      'Apri una nuova sessione in assiboard, per favore': 'New session in Axiboard',
      'Nuova sessione nel progetto A Seaboard': 'New session in Axiboard',
      'New session in Sito Axiboard': 'New session in Sito Axiboard',
      'Nuova sessione in Sito axi board, grazie': 'New session in Sito Axiboard',
      'Nuova sessione in Sito Assiboard': 'New session in Sito Axiboard',
      'Nuova sessione in Sito': 'New session in Sito',
      'Nuova sessione in Sito, per favore': 'New session in Sito',
      'Nuova sessione Codex in Axiboard, grazie': 'New Codex session in Axiboard',
      'Nuova sessione in Axiboard con Codex': 'New Codex session in Axiboard',
      'Nuova sessione Axiboard con Codex': 'New Codex session in Axiboard',
      'Nuova sessione in Sito Axiboard con Codex, grazie': 'New Codex session in Sito Axiboard',
      'Nuova sessione in Grazie': 'New session in Grazie',
      'Nuova sessione in Grazie, grazie': 'New session in Grazie',
      'Nuova sessione in Ok Computer': 'New session in Ok Computer',
      'Ok, nuova sessione in Ok Computer, ok': 'New session in Ok Computer',
      'Nuova sessione nel progetto Fine': 'New session in Fine',
      'Start a new session in the Fine project, please': 'New session in Fine',
      'Vai ad Axiboard': 'Go to Axiboard',
      'Vai al progetto assiboard': 'Go to Axiboard',
      'Go to the Axiboard project': 'Go to Axiboard',
      'Portami a Sito Axiboard': 'Go to Sito Axiboard',
      'Vai a Sito, grazie': 'Go to Sito',
      'Vai a Ok Computer': 'Go to Ok Computer',
      'Open the Ok Computer project': 'Go to Ok Computer',
      'Vai a Fine': 'Go to Fine',
      'Apri il progetto Grazie, grazie': 'Go to Grazie',
      'Apri il piano di Axiboard': 'Open Plan of Axiboard',
      'Apri il piano Axiboard': 'Open Plan of Axiboard',
      'Apri il piano di Sito Axiboard': 'Open Plan of Sito Axiboard',
      "Show me Axiboard's plan": 'Open Plan of Axiboard',
      'Open the Sito Axiboard plan, thanks': 'Open Plan of Sito Axiboard',
      'Apri la scheda Git di Fine': 'Open Git of Fine',
      'Open the Git tab of Axiboard': 'Open Git of Axiboard',
      "Open Axiboard's Git tab": 'Open Git of Axiboard',
      'Vai al piano, per favore': 'Open Plan of Girasole',
      'Apri le impostazioni di Axiboard': '? Open Settings | Open Settings of Axiboard',
      'Apri le impostazioni della voce': 'Open Settings, Voice',
    },
    withThese('Axiboard', 'Sito Axiboard', 'Sito', 'Grazie', 'Ok Computer', 'Fine'),
  );
});

test('where nothing is called so, the words around a request are only that', async () => {
  await each(
    {
      'Apri una nuova sessione Axiboard': 'New session in Girasole',
      'Nuova sessione, grazie': 'New session in Girasole',
      'Nuova sessione, va bene, grazie': 'New session in Girasole',
      'Nuova sessione in Sito Axiboard': 'New session in Sito',
      'Vai al piano, fine': 'Open Plan of Girasole',
      'Vai a Sito, ok': 'Go to Sito',
      'Nuova sessione in Axiboard': '? New session in Axiboard Mobile',
      'Nuova sessione in Grazie': '',
      'Vai a, grazie': '',
    },
    withThese('Sito', 'A'),
  );
  // The name as it was said is a part of one, and without its last word it is another: the user says which.
  await each({ 'Nuova sessione in Sito Axiboard': '? New session in Sito Axiboard Web | New session in Sito' }, withThese('Sito', 'Sito Axiboard Web'));
});

test('a part of a name goes to a page, and starts nothing without asking', async () => {
  await each(
    {
      'Nuova sessione in web': '? New session in web-server',
      'Nuova sessione in web server': 'New session in web-server',
      'Apri il piano di web': 'Open Plan of web-server',
      'Vai al progetto web': 'Go to web-server',
    },
    withThese('web-server'),
  );
});

test('a question that asks for nothing starts nothing: it is asked back', async () => {
  await each(
    {
      'Apri una nuova sessione?': '? New session in Girasole',
      'Nuova sessione?': '? New session in Girasole',
      'Open a new session in Borsa?': '? New session in Borsa',
      'Puoi aprire una nuova sessione?': 'New session in Girasole',
      'Ok, mi puoi aprire una nuova sessione?': 'New session in Girasole',
      'Could you open a new session in Borsa?': 'New session in Borsa',
      'Apri le impostazioni?': 'Open Settings',
    },
    GIRASOLE,
  );
});
