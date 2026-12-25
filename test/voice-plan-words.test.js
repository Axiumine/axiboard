// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the user asks for a task to be thought through, and for its plan
// otherwise, in Italian and in English; and what only sounds like it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { planWordsIn } = require(srcPaths.file('src/main/voice/plan-words'));

/** What a sentence asks for, in one word. */
function wants(said, onBoard = null) {
  const words = planWordsIn(said, onBoard);
  if (words?.wants === 'think') return words.hasTask ? 'think' : 'no-task';
  return words && (words.provider ?? words.wants);
}
/** The sentences that ask for something else than they should. */
const others = (sentences, wanted, onBoard) => sentences.filter(said => wants(said, onBoard) !== wanted);
/** A plan is on the board, and these are the projects. */
const BOARD = { questions: [], projects: ['Girasole', 'Acme API'] };
const ASKS = { ...BOARD, questions: ['Quale framework di test vuoi usare (es. Jest o Pytest)?'] };

test('a task to think through, wherever the wish is in the sentence', () => {
  assert.deepEqual(others([
    'Prima di agire aiutami a ragionare: come conviene fare i test?', 'Devo rifare la pagina di login. Aiutami a ragionare: come conviene farlo?', 'aiutami a pensare a come dividere il lavoro', 'Ok, ragioniamo su come spostare il database',
    'Ragiona prima su come fare i test', 'Fammi un piano per rifare la pagina', 'per favore, prepara un piano per i test', 'Puoi preparami un piano per la migrazione?', 'pensaci bene: conviene riscrivere il parser?',
    'Before you act, help me think: what is the best way to test it?', 'Help me plan the migration', 'Make a plan to rewrite the parser', 'Can you make me a plan for the tests?', 'think through how to split the page', 'I have to move the database, let\'s think',
  ], 'think'), []);
});

test('nothing after a verb of saying is a wish to think: it is what is told to someone, or was', () => {
  assert.deepEqual(others([
    'No, di\' a Menu che ragioniamo domani', 'e dì a Menu che ragioniamo', 'di\' anche a Menu che ragioniamo', 'di a Menu che ragioniamo domani', 'digli che ragioniamo domani', 'dillo a Menu: ragioniamo domani',
    'ho già detto a Menu che ragioniamo domani', 'gli ho detto che ragioniamo domani', 'ho appena chiesto a Menu: aiutami a ragionare', 'chiediglielo, ragioniamo domani', 'scrivi a Menu che ragioniamo', 'gli ho scritto che ragioniamo', 'rispondigli che ragioniamo domani',
    'fai sapere a tutti che ragioniamo domani', 'manda a Menu un messaggio: ragioniamo domani', 'manda un messaggio a Menu: ragioniamo domani', 'comunica a Menu che ragioniamo', 'send a message to Menu: let\'s think', 'dì: ragioniamo',
    'Menu told me let\'s think about it', 'I already told Menu let\'s think about it', 'she said help me think', 'did you ask Menu to help me plan the tests', 'anzi tell Menu let\'s think about it', 'write to Menu that we should think: let\'s think', 'I replied to Menu: help me think',
  ], null), []);
});

test('a task may have words that only look like those, and what is said after the wish is of the task', () => {
  assert.deepEqual(others([
    'message broker: aiutami a ragionare', 'message queue: help me think about it', 'prima di agire, aiutami a ragionare sui test', 'il formato di dicembre va cambiato: aiutami a ragionare', 'il venerdì di rilascio, ragioniamo',
    'devo scrivere i test del parser: aiutami a ragionare', 'I have to write the tests: help me think', 'il server non risponde: aiutami a ragionare', 'la risposta è lenta, ragioniamo', 'the server does not reply, let\'s think', 'come mandare i dati al servizio: aiutami a ragionare', 'sulla scrivania ci sono due finestre, ragioniamo', 'non so di che parametri ho bisogno: aiutami a ragionare', 'the message that appears is wrong, help me think', 'il messaggio che esce è sbagliato, ragioniamo',
    'ragiona prima di dire a Menu di fermarsi', 'help me think about how to tell Menu to stop',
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

test('a change is of the plan on the board only with a plan there, and in the words of a board', () => {
  const changes = ['Cambia il secondo passo: usa Codex', 'Change step 2 to use Codex', 'aggiungi un passo per i test', 'usa Codex per il passo 2', 'sposta il passo 3 prima del 2', 'merge the two steps', 'aggiungi alla lavagna i test', 'modifica la lavagna', 'put the tests on the board'];
  assert.deepEqual(others(changes, 'change', BOARD), []);
  assert.deepEqual(others(changes, null, null), []);
  assert.deepEqual(others(['cambia', 'usa la build di ieri', 'aggiungi un todo', 'move the file', 'add a note'], null, BOARD), []);
});

test('with a todo, a phase or a project in it, it is for the project and never for the board', () => {
  assert.deepEqual(others([
    'aggiungi al piano il todo comprare il dominio', 'aggiungi la fase collaudo al piano', 'aggiungi al piano del progetto i test', 'aggiungi al piano di Girasole i test', 'add a to-do to the plan: buy the domain', 'add a phase to the plan',
    'cambia la fase dei pagamenti', 'change the project plan', 'modifica il piano di Acme API', 'put the todos of the plan in order',
  ], null, BOARD), []);
});

test('when it may be for either, it is asked, and nothing is written again by guess', () => {
  assert.deepEqual(others([
    'aggiungi al piano i test', 'modifica il piano così che parta dai test', 'per favore cambia il modello', 'use Claude Code instead', 'change the plan to do the tests first', 'aggiungi il passo collaudo al piano di Girasole', 'cambia il passo 2 e aggiungi un todo',
  ], 'which-plan', BOARD), []);
  assert.deepEqual(others(['aggiungi al piano i test', 'cambia il modello'], null, null), []);
});

test('an answer to what the board asks is for the board', () => {
  assert.deepEqual(others(['usa Jest', 'usiamo pytest per favore', 'let\'s use Jest', 'la risposta è Jest', 'alla domanda rispondo Pytest', 'the answer is Jest'], 'change', ASKS), []);
  assert.deepEqual(others(['usa Jest', 'la risposta è Jest'], null, BOARD), [], 'it asks nothing');
  assert.deepEqual(others(['usa la build di ieri', 'use yesterday\'s build', 'usa', 'Jest'], null, ASKS), [], 'no word of the question');
  assert.deepEqual(others(['usa Jest nel progetto Girasole'], 'which-plan', ASKS), []);
});

test('what is said to a session, or about thinking, is none of these', () => {
  assert.deepEqual(others([
    'di\' alla sessione di fare un piano', 'tell the session to make a plan', 'apri il piano', 'vai al piano', 'open the plan', 'che cosa pensi di questo?', 'ho ragionato su questo', 'sì', 'spiega meglio', 'I was thinking about it', 'the session has to think first', '', '?',
  ], null, BOARD), []);
});
