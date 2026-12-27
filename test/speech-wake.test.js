// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Hearing the app's name at the start of what was said, and the words an engine is told to expect.
// The spellings below are what the three engines really wrote when synthetic Italian voices said "Axiboard", and the
// sentences what they wrote of ordinary talk with words that sound like it.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { afterName } = require(srcPaths.file('src/main/speech/wake'));
const { isTooMuchFor, repeatsVocabulary, vocabularyOf } = require(srcPaths.file('src/main/speech/vocabulary'));

const CALLED = [
  ['Axiboard, apri una nuova sessione.', 'apri una nuova sessione.'],
  ['Axiboard fermati.', 'fermati.'],
  ['Axiboard. Che cosa è rimasto?', 'Che cosa è rimasto?'],
  ['Axiboard: mostrami le sessioni', 'mostrami le sessioni'],
  ['Axiboard,fermati', 'fermati'],
  ["A Axiboard, leggimi l'ultimo messaggio", "leggimi l'ultimo messaggio"],
  ['Azyboard mostrami le sessioni', 'mostrami le sessioni'],
  ['Azybord, che cosa manca', 'che cosa manca'],
  ['Axibord fermati', 'fermati'],
  ['A psiboard leggimi il piano', 'leggimi il piano'],
  ['At Siborn chiede a Codex', 'chiede a Codex'],
  ['Apsyboard fermati', 'fermati'],
  ['Azi Bod apri una sessione', 'apri una sessione'],
  ['Azi borde crea un worktree', 'crea un worktree'],
  ['A Xiborg, leggimi il piano', 'leggimi il piano'],
  ['Pazzi Bord apri una sessione', 'apri una sessione'],
  ['Paziboard, apri una sessione', 'apri una sessione'],
  ['A Seaboard: Crea un worktree', 'Crea un worktree'],
  ['Axis board, fai il merge', 'fai il merge'],
  ['da Axiboard fermati.', 'fermati.'],
  ['Azibo ad file merge', 'file merge'],
  ["Axibo, leggi l'ultimo", "leggi l'ultimo"],
  ['A cyborg mostrami le sessioni', 'mostrami le sessioni'],
  ['Axiorg, vai al piano', 'vai al piano'],
  ['Maxibor, che cosa manca', 'che cosa manca'],
  ['A Cboard, chiede a Claude', 'chiede a Claude'],
  ['Pazzi bordo, mostami le sessioni', 'mostami le sessioni'],
  ['At Cybord, vai al piano', 'vai al piano'],
  ['Upsiboard fermati.', 'fermati.'],
  ['Taxi Board, mostrami il piano', 'mostrami il piano'],
  ['Absi Board, fermati', 'fermati'],
  ['Apsy Board mostrami le sessioni', 'mostrami le sessioni'],
  ['Acci boarde fermati', 'fermati'],
  ['Azi borre, fermati', 'fermati'],
  ['Pazzi Boad, leggimi il piano', 'leggimi il piano'],
  ['Pat Sibord apri una sessione', 'apri una sessione'],
  ['A C board, vai al piano', 'vai al piano'],
  ['Ehi Axiboard, fermati', 'fermati'],
  ['Ok Axiboard fermati', 'fermati'],
  ['Axiboard', ''],
  ['Axiboard.', ''],
];

const NOT_CALLED = [
  'Mio cugino ha comprato uno skateboard e la prima settimana è caduto',
  'Skateboard e bicicletta',
  'A bordo ci hanno dato un panino',
  'Il volo per Lisbona era pieno, a bordo ci hanno dato un panino',
  'Il collega di Oxford dice che basta premere',
  "L'assicurazione della macchina scade a fine mese",
  'Accidenti, ho di nuovo dimenticato le chiavi.',
  'Si comincia dal soffritto: sedano, carota e cipolla',
  'Stamattina il treno delle 7.40 è partito in ritardo',
  'Apri Axiboard e guarda le sessioni',
  'Si guarda, apri una sessione',
  'Ehi, fermati',
  'Ok',
  '...',
  '',
  // Words that are near the name, and words that are when they are joined.
  'Keyboard non va',
  'Dashboard aperta',
  'Password sbagliata',
  'Ha sei bordi',
  'Ha sei board aperte',
  'Ai bordi della strada è pieno di foglie',
  'Assi bordi e bulloni',
  'Sì, bordo',
  'Sì, bordo piscina',
  "A bordo non c'è campo",
  'A si bordo',
  'Abbordiamo il problema domani',
  'Assorbe troppa memoria',
  'Accordo raggiunto',
  'Asciuga i piatti, per favore',
  'Passi a bordo, prego',
  'Ok, a bordo',
  'A board',
  'A board of directors',
  'Aboard the ship',
  'A six board meeting',
  'As I board the train',
  'As board members we agree',
  'As I bore the cost',
  'Onboard the new hire',
  'Cardboard boxes',
  'Seaboard towns',
  'A sideboard for the kitchen',
  'Washboard and soap',
  'Is he bored',
  'I see boards everywhere',
  'A cyber attack',
  'The board said no',
  'Axi, board',
  // An ordinary word before "board" is not the name, however near it comes.
  'Easy board games for the evening',
  'ASCII board on the screen',
  'Axe board and nails',
  'Any board members here',
  'Ask board members first',
  'Ash board on the wall',
  'Hash board of the miner',
  'Happy board',
  'Hazy board',
  'Icy board',
  'Lazy board',
  'Mac board',
  'Ex-board members',
];

for (const [text, rest] of CALLED) {
  test(`"${text}" calls the app`, () => {
    assert.equal(afterName(text), rest);
  });
}

for (const text of NOT_CALLED) {
  test(`"${text}" does not call the app`, () => {
    assert.equal(afterName(text), null);
  });
}

test("the engine is told the app's words first, then the names of the projects, each once", () => {
  const words = vocabularyOf(['Girasole', '  ', 'girasole', 'codex', 'Mare aperto ']);
  assert.equal(words[0], 'Axiboard');
  assert.deepEqual(words.slice(-2), ['Girasole', 'Mare aperto']);
  assert.equal(words.filter((word) => word.toLowerCase() === 'codex').length, 1);
});

test('with very many projects only the first ones are told', () => {
  const words = vocabularyOf(Array.from({ length: 500 }, (_, at) => `Project ${at}`));
  assert.equal(words.length, 100);
  assert.equal(words.at(-1), `Project ${99 - vocabularyOf([]).length}`);
});

test('an engine that hears no words and recites its list is found out', () => {
  const words = vocabularyOf(['Girasole']);
  assert.equal(repeatsVocabulary('Axiboard, Claude Code, Codex, OpenCode, GitHub, Git.', words), true);
  assert.equal(repeatsVocabulary('codex opencode github git pull request merge commit', words), true);
  assert.equal(repeatsVocabulary(words.join(', '), words), true);
});

test('words of the list in a sentence are only words, and so are a few of them alone', () => {
  const words = vocabularyOf(['The long name of a project', 'Girasole']);
  for (const text of [
    'Claude Code, Codex, OpenCode.',
    'pull request, merge commit',
    'fai commit push branch worktree',
    'GitHub, Git, pull request, merge, commit',
    'Release, review, Docker',
    'Apri una pull request, fai merge e commit',
    'Chiedi a Claude Code e a Codex',
    'Apri The long name of a project',
    'The long name of a project',
    'Fai la pull request, merge, commit e push, poi apri una sessione e scrivi che cosa manca nel piano di oggi',
    'Quando hai finito con Codex, OpenCode, GitHub, Git, pull request e merge, dimmi che cosa manca ancora nel piano di oggi e in quello di domani',
    '',
  ])
    assert.equal(repeatsVocabulary(text, words), false, text);
});

test('how fast anyone speaks tells what nobody said', () => {
  assert.equal(isTooMuchFor('Non lo so', 350), false);
  assert.equal(isTooMuchFor('Sì', 200), false);
  assert.equal(isTooMuchFor('Claude Code, Codex, OpenCode.', 1200), false);
  assert.equal(isTooMuchFor('Claude Code, Codex, OpenCode.', 300), true);
  assert.equal(isTooMuchFor('', 100), false);
});
