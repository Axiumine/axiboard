// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { cleanAlertText, wordedAs, FINISHED_BODY, ATTENTION_BODY } = require(paths.file('alert-words'));

test('the agent\'s text is one line without terminal codes or the notice\'s prefix', () => {
  assert.equal(cleanAlertText('Claude Code · Fix the build: \x1b[1mAllow\x1b[0m\x07\n\n  Bash?\t\x00 '), 'Allow Bash?');
  assert.equal(cleanAlertText('\x1b]8;;http://example.test\x07link\x1b]8;;\x1b\\ done\x9f'), 'link done');
  assert.equal(cleanAlertText('Claude Code needs your permission to use Bash'), 'Claude Code needs your permission to use Bash');
  assert.equal(cleanAlertText(' \n\x07 '), '');
});

test('secrets are masked before the text is cut to 200 characters', () => {
  // The token starts before the cut and ends after it: cut first, its start would be left readable.
  const text = `${'a'.repeat(190)} ghp_${'x'.repeat(40)} end`;
  assert.equal(cleanAlertText(text), `${'a'.repeat(190)} *** end`.slice(0, 200));
  assert.doesNotMatch(cleanAlertText(text), /ghp_/);
  const cleaned = cleanAlertText('run with API_KEY=abc123 now');
  assert.equal(cleaned, 'run with API_KEY=*** now');
});

test('the marks of markdown do not hide a secret', () => {
  assert.equal(cleanAlertText('The password: `hunter2`'), 'The password: ***');
  const quoted = cleanAlertText('Set API_KEY=`abc123def` in .env');
  assert.equal(quoted, 'Set API_KEY=*** in .env');
  assert.equal(cleanAlertText('Use **password**: hunter2'), 'Use password: ***');
  assert.equal(cleanAlertText('Read `$HOME` with token=`$TOKEN`'), 'Read $HOME with token=$TOKEN');
});

test('the notice\'s prefix goes whole when the session\'s title holds a colon', () => {
  const notice = 'Claude Code · Fix: login page: Claude needs your permission: Bash';
  assert.equal(cleanAlertText(notice, 'Fix: login page'), 'Claude needs your permission: Bash');
  assert.equal(cleanAlertText(' \x07Claude Code · A `b`: c', 'A `b`'), 'c');
});

test('the cut counts characters, not their halves', () => {
  assert.equal(cleanAlertText('🙂'.repeat(300)), '🙂'.repeat(200));
});

test('off, an alert says its fixed sentence; a change to review names its file only', () => {
  assert.equal(wordedAs({ kind: 'finished', body: 'x' }, false).body, FINISHED_BODY);
  assert.equal(wordedAs({ kind: 'attention', body: 'x' }, false).body, ATTENTION_BODY);
  assert.equal(wordedAs({ kind: 'attention', body: 'Wants to change a.ts', diffId: 'd' }, false).body, 'Wants to change a.ts');
  const alert = { kind: 'finished', body: 'x' };
  assert.equal(wordedAs(alert, true), alert);
});

test('off, a quiet session is told of without its command', () => {
  assert.equal(wordedAs({ kind: 'attention', body: 'Still running after 30m: npm test', quiet: 'A command is still running after 30m' }, false).body, 'A command is still running after 30m');
});
