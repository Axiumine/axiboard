// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What was dictated, put in a session: in its Chat or at its prompt, never sent, and never as an answer.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { asOneLine } = require(srcPaths.file('src/common/one-line'));
const { inTheWay, putInSession } = require(srcPaths.file('src/main/listening/in-session'));

/** A session, and where what is put in it lands. */
function setUp({ session = { cliHarness: 'codex' }, chat = false, terminal = { ok: true } } = {}) {
  const put = [];
  const deps = {
    session: (id) => (id === 's1' ? session : undefined),
    inChat: async (id, text) => {
      if (chat) put.push(['chat', id, text]);
      return chat;
    },
    inTerminal: async (request) => {
      put.push(['terminal', request]);
      return terminal;
    },
  };
  return { put, deps, say: (text, id = 's1') => putInSession(deps, id, text) };
}

test('it goes in the Chat that is open, else at the prompt of the terminal, as one line', async () => {
  const chat = setUp({ chat: true });
  assert.deepEqual(await chat.say('Correggi il test\ne riprova'), { ok: true });
  assert.deepEqual(chat.put, [['chat', 's1', 'Correggi il test e riprova']]);
  const terminal = setUp();
  assert.deepEqual(await terminal.say('Correggi\r\n\r\nil test \u001b[A\u0003ora\u2028poi'), { ok: true });
  assert.deepEqual(terminal.put, [['terminal', { how: 'dictate', sessionId: 's1', cli: 'codex', text: 'Correggi il test [A ora poi', readText: '', readConfident: false }]]);
});

test('nothing is a line of its own: no key that sends, moves or stops is left in it', () => {
  assert.equal(asOneLine('a\n\n b\tc\u0000\u0085\u2029d '), 'a b c d');
  assert.equal(asOneLine('rm\n\r\u001b\u007f x'), 'rm x');
});

test('a session that waits for the user gets nothing: it would be an answer', async () => {
  for (const sign of ['_titleAttention', '_needsAttention', '_confirming']) {
    const { put, say } = setUp({ session: { cliHarness: 'claude', [sign]: true } });
    const done = await say('1');
    assert.equal(done.ok, false);
    assert.match(done.error, /waits for your answer/);
    assert.deepEqual(put, []);
  }
});

test('it is asked again when the Chat did not take it: the session may have begun to wait', async () => {
  const session = { cliHarness: 'claude' };
  const { put, deps } = setUp({ session });
  const done = await putInSession(
    {
      ...deps,
      inChat: async () => {
        session._needsAttention = true;
        return false;
      },
    },
    's1',
    'due',
  );
  assert.deepEqual([done.ok, put], [false, []]);
});

test('a session that is over, or was never there, and nothing to say', async () => {
  assert.match((await setUp({ session: { exited: true } }).say('ciao')).error, /not running/);
  assert.match((await setUp().say('ciao', 'other')).error, /not running/);
  const nothing = setUp();
  assert.equal((await nothing.say(' \n ')).ok, false);
  assert.deepEqual(nothing.put, []);
});

test('why the terminal took nothing is told', async () => {
  assert.deepEqual(await setUp({ terminal: { ok: false, error: 'The main window is not open.' } }).say('ciao'), { ok: false, error: 'The main window is not open.' });
  assert.equal((await setUp({ terminal: { ok: false } }).say('ciao')).ok, false);
});

test('a session of the shell, or of a CLI it does not know, is written in as the others', async () => {
  const { put, say } = setUp({ session: {} });
  await say('ciao');
  assert.equal(put[0][1].cli, 'claude');
});

test('what a message would land in is asked of the page, and in doubt it is not sent; not for OpenCode', async () => {
  const { put, deps } = setUp();
  assert.equal(await inTheWay(deps, 's1'), null);
  assert.deepEqual(put, [['terminal', { how: 'look', sessionId: 's1', cli: 'codex', text: '', readText: '', readConfident: false }]]);
  const answers = [];
  for (const error of ['draft', 'none', 'unread', 'The main window is not open.', undefined]) answers.push(await inTheWay(setUp({ terminal: { ok: false, error } }).deps, 's1'));
  assert.deepEqual(answers, ['has-draft', 'menu', 'unread', 'unread', 'unread']);
  const none = setUp();
  await inTheWay(none.deps, 'unknown');
  assert.equal(none.put[0][1].cli, 'claude');
  const service = setUp({ session: { cliHarness: 'opencode' } });
  assert.deepEqual([await inTheWay(service.deps, 's1'), service.put], [null, []]);
});
