// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the user asks for a task to be thought through, and for its plan
// otherwise, in Italian and in English; and what only sounds like it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { planWordsIn } = require(srcPaths.file('src/main/voice/plan-words'));

/** What a sentence asks for, in one word. */
function wants(said, hasPlan = false) {
  const words = planWordsIn(said, hasPlan);
  if (words?.wants === 'think') return words.hasTask ? 'think' : 'no-task';
  return words && (words.provider ?? words.wants);
}
/** The sentences that ask for something else than they should. */
const others = (sentences, wanted, hasPlan) => sentences.filter(said => wants(said, hasPlan) !== wanted);

test('a task to think through, wherever the wish is in the sentence', () => {
  assert.deepEqual(others([
    'Prima di agire aiutami a ragionare: come conviene fare i test?', 'Devo rifare la pagina di login. Aiutami a ragionare: come conviene farlo?', 'aiutami a pensare a come dividere il lavoro', 'Ok, ragioniamo su come spostare il database',
    'Ragiona prima su come fare i test', 'Fammi un piano per rifare la pagina', 'per favore, prepara un piano per i test', 'Puoi preparami un piano per la migrazione?', 'pensaci bene: conviene riscrivere il parser?',
    'Before you act, help me think: what is the best way to test it?', 'Help me plan the migration', 'Make a plan to rewrite the parser', 'Can you make me a plan for the tests?', 'think through how to split the page', 'I have to move the database, let\'s think',
  ], 'think'), []);
});

test('with nothing to think about, it is asked for', () => {
  assert.deepEqual(others(['Aiutami a ragionare', 'Prima di agire, aiutami a ragionare.', 'ok, ragioniamo', 'fai un piano', 'Fammi un piano per favore', 'help me think', 'make a plan', 'think it through, please'], 'no-task'), []);
  assert.deepEqual(others([
    'Prima di agire aiutami a ragionare: come conviene farlo?', 'aiutami a ragionare, qual è il modo migliore?', 'Ragioniamo: da dove partire? Secondo te come faresti?', 'pensaci bene, che cosa conviene fare?',
    'Before you act, help me think: what is the best way?', 'help me think how we should do this', 'think it through: what\'s the best way to do it?',
  ], 'no-task'), [], 'it asks how, and does not say of what');
});

test('the same task by another one, by name', () => {
  assert.deepEqual(others(['Rifallo con Codex', 'ragiona con Codex, per favore', 'ok, rifai il piano con Codex', 'think again with Codex', 'redo it with codex.'], 'codex'), []);
  assert.deepEqual(others(['rifai il ragionamento con Claude Code', 'fai ragionare Claude', 'think it through with Claude Code'], 'claude'), []);
  assert.deepEqual(others(['rifallo con open code', 'redo the plan with OpenCode'], 'opencode'), []);
  assert.deepEqual(others(['rifallo con il modello locale', 'think with the local model'], 'local'), []);
  assert.deepEqual(others(['rifallo con calma'], null), []);
});

test('a change is one only with a plan there, and in its words', () => {
  const changes = ['Cambia il secondo passo: usa Codex', 'modifica il piano così che parta dai test', 'Change step 2 to use Codex', 'aggiungi un passo per i test', 'usa Codex per il passo 2', 'use Claude Code instead', 'sposta il passo 3 prima del 2', 'per favore cambia il modello', 'merge the two steps'];
  assert.deepEqual(others(changes, 'change', true), []);
  assert.deepEqual(others(changes, null, false), []);
  assert.deepEqual(others(['cambia', 'usa la build di ieri', 'aggiungi un todo', 'move the file', 'add a note'], null, true), []);
});

test('what is said to a session, or about thinking, is none of these', () => {
  assert.deepEqual(others([
    'di\' alla sessione di fare un piano', 'tell the session to make a plan', 'apri il piano', 'vai al piano', 'open the plan', 'che cosa pensi di questo?', 'ho ragionato su questo', 'sì', 'spiega meglio', 'I was thinking about it', 'the session has to think first', '', '?',
  ], null, true), []);
});
