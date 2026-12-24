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
  const lines = text.split('\n## ').find(each => each.startsWith(`${part}\n`)).split('\n').slice(1);
  return lines.filter(line => line && !line.startsWith('#')).map(line => line.split(' => '));
}

/** What a sentence did, as the file writes it: '' for nothing. */
async function done(said, given) {
  const app = talkingTo(given);
  await app.say(said);
  const turn = app.turn();
  const choices = turn.card?.rows.map(({ text }) => text) ?? [];
  if (choices.length) return app.ran.length ? 'it did something, and asked' : `? ${choices.join(' | ')}`;
  assert.equal(app.ran.length > 0, turn.state === 'done', said);
  return turn.state === 'done' ? turn.action : '';
}

for (const [part, least] of [['Commands', 60], ['Asked', 4], ['Nothing', 40]]) {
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
  const projects = [...GIRASOLE, ...names.map(name => ({ id: name, name, root: `/work/${name}` }))];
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
  const was = {};
  for (const said of Object.keys(expected)) was[said] = await done(said, { projects });
  assert.deepEqual(was, expected);
});
