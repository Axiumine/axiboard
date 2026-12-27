// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The agent's questions as the chat reads them (shared/src/chat/questions): from the input of AskUserQuestion
// (Claude Code's, and OpenCode's question as the desktop maps it) and from the text of its result.
const test = require('node:test');
const assert = require('node:assert/strict');
const { questionsOf, replyOf } = require('../shared/src/chat/questions.ts');
const { groupTools } = require('../shared/src/chat/chat-groups.ts');
const { Transcript } = require('../shared/src/chat/transcript.ts');

const DB = { question: 'Which database?', header: 'Storage', multiSelect: false, options: [{ label: 'SQLite', description: 'One file' }, { label: 'Postgres' }] };
const EXTRAS = { question: 'What else?', header: 'Extras', multiSelect: true, options: [{ label: 'Logs' }, { label: 'Metrics, traces' }, { label: 'Metrics' }] };

const tool = (input, result, error) => ({ kind: 'tool', id: 't', name: 'AskUserQuestion', summary: '', input, result, error });
const reply = (questions, result, error) => {
  const item = tool({ questions }, result, error);
  return replyOf(item, questionsOf(item));
};
const answered = (text) => `Your questions have been answered: ${text}. You can now continue with these answers in mind.`;
const none = { chosen: [], written: '' };

test('questions, options and descriptions are read from the input, also from JSON text', () => {
  const read = [
    {
      header: 'Storage',
      text: 'Which database?',
      multiSelect: false,
      options: [
        { label: 'SQLite', description: 'One file' },
        { label: 'Postgres', description: '' },
      ],
    },
  ];
  assert.deepEqual(questionsOf(tool({ questions: [DB] })), read);
  assert.deepEqual(questionsOf(tool(JSON.stringify({ questions: [DB] }))), read);
  // A question with no header, answered only by hand.
  assert.deepEqual(questionsOf(tool({ questions: [{ question: 'Name?', options: [] }] })), [{ header: '', text: 'Name?', multiSelect: false, options: [] }]);
});

test('input that cannot be read gives no card', () => {
  const bad = [
    undefined,
    'not json',
    {},
    { questions: 'none' },
    { questions: [] },
    { questions: [null] },
    { questions: [{ options: [] }] },
    { questions: [{ question: '  ', options: [] }] },
    { questions: [{ question: 'Q?' }] },
    { questions: [{ question: 'Q?', options: [{ label: '' }] }] },
    { questions: [{ question: 'Q?', options: ['a'] }] },
    { questions: [DB, { question: 7, options: [] }] },
  ];
  for (const input of bad) assert.equal(questionsOf(tool(input)), null, JSON.stringify(input));
  assert.equal(questionsOf({ kind: 'tool', id: 't', name: 'Read', summary: '', input: { questions: [DB] } }), null);
  assert.equal(questionsOf({ kind: 'user', id: 'u', text: 'hi' }), null);
});

test('one choice, several choices and an answer written by hand', () => {
  assert.deepEqual(reply([DB, EXTRAS], answered('"Which database?"="Postgres", "What else?"="Logs, Metrics, traces, a dashboard"')), {
    state: 'answered',
    answers: [
      { chosen: [1], written: '' },
      { chosen: [1, 0], written: 'a dashboard' },
    ],
  });
  assert.deepEqual(reply([EXTRAS], answered('"What else?"="Metrics, Logs"')).answers, [{ chosen: [2, 0], written: '' }]);
  assert.deepEqual(reply([DB], answered('"Which database?"="A "flat" file, for now"')).answers, [{ chosen: [], written: 'A "flat" file, for now' }]);
});

test("OpenCode's result, an unanswered question, and the preview or notes of an answer", () => {
  const opencode = 'User has answered your questions: "Which database?"="SQLite", "What else?"="Unanswered". You can now continue with the user\'s answers in mind.';
  assert.deepEqual(reply([DB, EXTRAS], opencode).answers, [{ chosen: [0], written: '' }, none]);
  assert.deepEqual(reply([DB], answered('"Which database?"="SQLite" selected preview:\nx')).answers, [{ chosen: [0], written: '' }]);
  // Claude Code's words when an answer was written by hand.
  assert.deepEqual(reply([DB], 'The user answered: "Which database?"="DuckDB". Read the answers carefully.').answers, [{ chosen: [], written: 'DuckDB' }]);
  assert.deepEqual(reply([DB], answered('"Which database?"="SQLite" user notes: small')).answers, [{ chosen: [0], written: '' }]);
  assert.deepEqual(reply([DB], '"Which database?"="SQLite"').answers, [{ chosen: [0], written: '' }]);
});

test('no result yet, cancelled, and a result with no answer', () => {
  assert.equal(reply([DB]), null);
  assert.equal(replyOf({ kind: 'user', id: 'u', text: 'hi' }, []), null);
  assert.deepEqual(reply([DB], 'The user dismissed this question', true), { state: 'cancelled', answers: [] });
  for (const result of ['The user did not answer the questions.', answered('"Which database?"="[No preference]"'), '"Which database?"="cut…']) {
    assert.deepEqual(reply([DB], result), { state: 'unanswered', answers: [none] }, result);
  }
});

const call = (id, name, input) => ({ type: 'assistant', uuid: id, message: { content: [{ type: 'tool_use', id, name, input }] } });

test('a question shown as a card is never folded into a group of calls', () => {
  const items = new Transcript().add([call('a', 'Read', {}), call('b', 'AskUserQuestion', { questions: [DB] }), call('c', 'Read', {})]);
  assert.deepEqual(
    groupTools(items).map((row) => row.kind),
    ['item', 'item', 'item'],
  );
  // Without cards, and with input no card can show, it folds like any tool.
  assert.deepEqual(
    groupTools(items, false).map((row) => row.kind),
    ['tools'],
  );
  const unread = new Transcript().add([call('a', 'Read', {}), call('b', 'AskUserQuestion', { questions: 'x' })]);
  assert.deepEqual(
    groupTools(unread).map((row) => row.kind),
    ['tools'],
  );
});

test('a question is open until it has a result or the conversation goes on, whatever call follows it', () => {
  const ask = (id) => call(id, 'AskUserQuestion', { questions: [DB] });
  const open = (entries, cards) =>
    groupTools(new Transcript({ thinking: true }).add(entries), cards)
      .filter((row) => row.open)
      .map((row) => row.id);
  const thinking = { type: 'assistant', uuid: 'th', message: { content: [{ type: 'thinking', thinking: 'hm' }] } };
  assert.deepEqual(open([ask('a'), ask('b'), call('c', 'Bash', {}), thinking, call('d', 'Read', {})]), ['a', 'b']);
  const said = { type: 'assistant', uuid: 's', message: { content: 'On we go' } };
  assert.deepEqual(open([ask('a'), said, ask('b')]), ['b']);
  assert.deepEqual(open([ask('a'), { type: 'user', uuid: 'u', message: { content: 'no' } }]), []);
  assert.deepEqual(open([ask('a')], false), []);
  // A plan is one too, with or without cards for the questions; the first is what the CLI's prompt shows.
  const plan = call('p', 'ExitPlanMode', { plan: '# Ship it' });
  assert.deepEqual(open([plan], false), ['p']);
  const rows = groupTools(new Transcript().add([plan, ask('a')]));
  assert.deepEqual(
    rows.map((row) => [row.id, row.open, !!row.next]),
    [
      ['p', true, true],
      ['a', true, false],
    ],
  );
});

test('the answers to long questions are not cut with the other results', () => {
  const long = 'x'.repeat(3000);
  const result = (id, content) => ({ type: 'user', uuid: `r${id}`, message: { content: [{ type: 'tool_result', tool_use_id: id, content }] } });
  const items = new Transcript().add([call('a', 'AskUserQuestion', {}), result('a', answered(`"${long}"="yes"`)), call('b', 'Bash', {}), result('b', long)]);
  assert.equal(items[0].result, answered(`"${long}"="yes"`));
  assert.equal(items[1].result.length, 2001);
});
