// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is at the prompt of a session and what is typed there where no window has its terminal
// (src/main/app/screenless-prompt.ts): the screen is drawn from what the terminal was written, and is made up here.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { screenlessPrompt } = require(srcPaths.file('src/main/app/screenless-prompt.ts'));
const { rowFromText } = require(srcPaths.file('shared/src/tui-prompt-reader.ts'));

const RULE = '─'.repeat(40);
/** Claude's box with `text` in it, as its screen has it. */
const box = (text) => [RULE, `❯ ${text}`, RULE].map((line) => rowFromText(line));
const EMPTY = box('');
const DRAFT = box('fix the bug');
const MENU = ['Update now?', '  1. Yes', '  2. No'].map((line) => rowFromText(line));
/** Codex's composer, which the reader of Claude does not know. */
const CODEX = ['› write the tests', '', '  100% left'].map((line) => rowFromText(line));

/** `screen`: what the sessions show, or a function that draws it; null where nobody gave one. `more` is put on the session. */
function world({ screen = EMPTY, more = {}, write } = {}) {
  const typed = [];
  const drawn = [];
  const sent = [];
  const session = {
    runtime: 'claude',
    outputBuffer: ['hello'],
    pty: {
      cols: 90,
      rows: 20,
      write:
        write ??
        ((data) => {
          typed.push(data);
        }),
    },
    ...more,
  };
  const draw =
    screen === null
      ? null
      : async (...args) => {
          drawn.push(args);
          return typeof screen === 'function' ? screen(session) : screen;
        };
  const ask = screenlessPrompt({
    sessionOf: (id) => (id === 's1' ? session : undefined),
    screenRows: () => draw,
    delivery: {
      onUserInput: (...args) => {
        sent.push(args);
      },
    },
  });
  const request = (how, text = '', sessionId = 's1') => ask({ how, sessionId, cli: 'claude', text, readText: '', readConfident: false });
  return { typed, drawn, sent, session, look: (sessionId) => request('look', '', sessionId), dictate: (text, sessionId) => request('dictate', text, sessionId) };
}

test('a look is ok only when the prompt is there and empty, and else says what is there', async () => {
  for (const [screen, answer] of [
    [EMPTY, { ok: true }],
    [DRAFT, { ok: false, error: 'draft' }],
    [MENU, { ok: false, error: 'none' }],
    [[], { ok: false, error: 'unread' }],
    [null, { ok: false, error: 'unread' }],
    [
      () => {
        throw new Error('no screen');
      },
      { ok: false, error: 'unread' },
    ],
  ]) {
    const app = world({ screen });
    assert.deepEqual(await app.look(), answer);
    assert.deepEqual(app.typed, []);
  }
  assert.deepEqual(await world().look('gone'), { ok: false, error: 'unread' });
  const over = world({ more: { exited: true } });
  assert.deepEqual([await over.look(), over.drawn], [{ ok: false, error: 'unread' }, []]);
});

test('of a replay whose start is gone, a box that is not there may be only one that was not drawn again', async () => {
  const cut = { replayCut: true };
  const app = world({ screen: MENU, more: cut });
  assert.deepEqual(await app.look(), { ok: false, error: 'unread' }, 'so a paired device does not keep the message back');
  assert.deepEqual(await app.dictate('go'), { ok: false, error: 'The terminal could not be read, so nothing was put there.' });
  assert.deepEqual(app.typed, []);
  // What is in the part that was drawn is read as ever.
  assert.deepEqual(await world({ more: cut }).look(), { ok: true });
  assert.deepEqual(await world({ screen: DRAFT, more: cut }).look(), { ok: false, error: 'draft' });
});

test('the screen is drawn from what the terminal was written, at its size, and read with the CLI of the session', async () => {
  const app = world({ screen: CODEX, more: { runtime: 'codex' } });
  assert.deepEqual(await app.look(), { ok: false, error: 'draft' });
  assert.deepEqual(app.drawn, [['hello\x1b[?25l', 90, 20]]);
  const unsized = world({ more: { runtime: null, pty: { write() {} } } });
  assert.deepEqual(await unsized.look(), { ok: true }, 'with no CLI of its own it is read as the one that was asked for');
  assert.deepEqual(unsized.drawn[0].slice(1), [120, 30]);
});

test('a sentence is typed at an empty prompt and after a draft, and never with Enter', async () => {
  for (const screen of [EMPTY, DRAFT]) {
    const app = world({ screen });
    assert.deepEqual(await app.dictate('  run the tests\nthen stop  '), { ok: true });
    assert.deepEqual(app.typed, ['run the tests\x1b[13;2uthen stop ']);
    assert.ok(!app.typed[0].includes('\r'));
    assert.deepEqual(app.sent, [['s1', app.typed[0]]]);
  }
  const forked = world({ more: { realSessionId: 's2' } });
  await forked.dictate('go');
  assert.deepEqual(forked.sent, [['s2', 'go ']]);
});

/** A screen that is read while the CLI begins to ask something. */
function askingMeanwhile(session) {
  session._titleAttention = true;
  return EMPTY;
}

test('nothing is typed where it could be an answer, or where nobody can tell', async () => {
  for (const [given, error] of [
    [{ more: { _needsAttention: true } }, 'The CLI is waiting for your answer.'],
    [{ more: { _confirming: true } }, 'The CLI is waiting for your answer.'],
    [{ screen: MENU }, 'The terminal shows a menu, not its prompt.'],
    [{ screen: [] }, 'The terminal could not be read, so nothing was put there.'],
    [{ screen: null }, 'The terminal could not be read, so nothing was put there.'],
    [{ more: { exited: true } }, 'The session is not running.'],
    // It began to ask while its screen was read.
    [{ screen: askingMeanwhile }, 'The CLI is waiting for your answer.'],
  ]) {
    const app = world(given);
    assert.deepEqual(await app.dictate('yes'), { ok: false, error });
    assert.deepEqual([app.typed, app.sent], [[], []], error);
  }
  const app = world();
  assert.deepEqual(await app.dictate('go', 'gone'), { ok: false, error: 'The session is not running.' });
  assert.deepEqual(await app.dictate(' \u0007 '), { ok: false, error: 'There is nothing to put in the session.' });
  assert.deepEqual([app.typed, app.drawn], [[], []]);
});

test('a plain terminal has no box that could be missing: it takes the sentence with no screen read', async () => {
  const app = world({ screen: MENU, more: { isPlainTerminal: true, runtime: null } });
  assert.deepEqual(await app.dictate('ls'), { ok: true });
  assert.deepEqual([app.typed, app.drawn], [['ls '], []]);
});

test('a terminal that refuses the write is said to have', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const app = world({
    write: () => {
      throw new Error('gone');
    },
  });
  assert.deepEqual(await app.dictate('go'), { ok: false, error: 'The terminal did not take it.' });
  assert.deepEqual(app.sent, []);
});
