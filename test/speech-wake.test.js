// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Hearing the app's name at the start of what was said, and the words an engine is told to expect.
// The spellings below are what the three engines really wrote when synthetic Italian voices said "Axiboard", and the
// sentences what they wrote of ordinary talk with words that sound like it.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { afterName } = require(srcPaths.file('src/main/speech/wake'));
const { repeatsVocabulary, vocabularyOf } = require(srcPaths.file('src/main/speech/vocabulary'));

const CALLED = [
  ['Axiboard, apri una nuova sessione.', 'apri una nuova sessione.'],
  ['Axiboard fermati.', 'fermati.'],
  ['Axiboard. Che cosa è rimasto?', 'Che cosa è rimasto?'],
  ['Axiboard: mostrami le sessioni', 'mostrami le sessioni'],
  ['Axiboard,fermati', 'fermati'],
  ['A Axiboard, leggimi l\'ultimo messaggio', 'leggimi l\'ultimo messaggio'],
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
  ['Axibo, leggi l\'ultimo', 'leggi l\'ultimo'],
  ['A cyborg mostrami le sessioni', 'mostrami le sessioni'],
  ['Axiorg, vai al piano', 'vai al piano'],
  ['Maxibor, che cosa manca', 'che cosa manca'],
  ['Axi Ward mostrami le sessioni', 'mostrami le sessioni'],
  ['Upsiboard fermati.', 'fermati.'],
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
  'L\'assicurazione della macchina scade a fine mese',
  'Accidenti, ho di nuovo dimenticato le chiavi.',
  'Si comincia dal soffritto: sedano, carota e cipolla',
  'Stamattina il treno delle 7.40 è partito in ritardo',
  'Apri Axiboard e guarda le sessioni',
  'Si guarda, apri una sessione',
  'Ehi, fermati',
  'Ok',
  '...',
  '',
];

for (const [text, rest] of CALLED) {
  test(`"${text}" calls the app`, () => { assert.equal(afterName(text), rest); });
}

for (const text of NOT_CALLED) {
  test(`"${text}" does not call the app`, () => { assert.equal(afterName(text), null); });
}

test('the engine is told the app\'s words first, then the names of the projects, each once', () => {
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
  assert.equal(repeatsVocabulary('axiboard claude code codex', words), true);
  assert.equal(repeatsVocabulary('Release, review, Docker, Girasole', words), true);
});

test('words of the list in a sentence are only words', () => {
  const words = vocabularyOf(['The long name of a project', 'Girasole']);
  for (const text of [
    'Apri una pull request, fai merge e commit',
    'Chiedi a Claude Code e a Codex',
    'Apri The long name of a project',
    'The long name of a project',
    'Fai la pull request, merge, commit e push, poi apri una sessione e scrivi che cosa manca nel piano di oggi',
    '',
  ]) assert.equal(repeatsVocabulary(text, words), false, text);
});
