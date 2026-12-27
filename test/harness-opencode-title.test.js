// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The OpenCode harness: what the title and the records of a terminal say, the launch arguments and the ids.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const opencode = require(srcPaths.file('harnesses/opencode'));

// --- activity ---
//
// OpenCode's title says nothing about activity ("OpenCode", or "OC | <title>").
// Its state comes as OSC 7501 records: state=idle|working|blocked|clear, an
// optional session id, and base64 title and message fields.

const b64 = (text) => Buffer.from(text, 'utf8').toString('base64');

test('the title is never read as a state', () => {
  assert.equal(opencode.parseTitleState('OpenCode'), null);
  assert.equal(opencode.parseTitleState('OC | Fix the login'), null);
  assert.equal(opencode.parseTitleState(''), null);
});

test('the session title is taken from "OC | <title>"', () => {
  assert.equal(opencode.titleFromTerminal('OC | Fix the login'), 'Fix the login');
  assert.equal(opencode.titleFromTerminal('OpenCode'), null);
  assert.equal(opencode.titleFromTerminal(''), null);
  assert.equal(opencode.titleFromTerminal('OC | '), null);
});

test('a notification asking for input is attention, any other one is idle', () => {
  assert.equal(opencode.classifyNotification('Permission needs input'), 'attention');
  assert.equal(opencode.classifyNotification('Input needs response'), 'attention');
  assert.equal(opencode.classifyNotification('Session done'), 'idle');
  assert.equal(opencode.classifyNotification(''), null);
});

test('OSC 7501 records map onto busy, attention and idle', () => {
  assert.deepEqual(opencode.parseStatusReport(`state=working:app=opencode:title=${b64('Fix the login')}`), { state: 'busy', id: null, kind: null, title: 'Fix the login', message: null });
  assert.deepEqual(opencode.parseStatusReport('state=working:id=ses_abc:app=opencode'), { state: 'busy', id: 'ses_abc', kind: null, title: null, message: null });
  assert.deepEqual(opencode.parseStatusReport(`state=blocked:id=ses_abc:kind=permission:app=opencode:title=${b64('T')}:msg=${b64('Permission needs input')}`), { state: 'attention', id: 'ses_abc', kind: 'permission', title: 'T', message: 'Permission needs input' });
  assert.equal(opencode.parseStatusReport('state=idle:app=opencode').state, 'idle');
  // A session that is no longer pending, or the TUI quitting.
  assert.equal(opencode.parseStatusReport('state=clear:id=ses_abc').state, 'idle');
  assert.equal(opencode.parseStatusReport('state=clear').state, 'idle');
});

test("the id in a record is the session's, as OpenCode writes it: a long or unusual id becomes a hash", () => {
  // OpenCode's TUI keeps an id of up to 32 letters, digits and _ . + -, and puts ses_ and 16 hex digits of its SHA-256 for any other.
  const hashed = (id) => `ses_${require('node:crypto').createHash('sha256').update(id).digest('hex').slice(0, 16)}`;
  const own = opencode.newSessionId();
  assert.equal(opencode.statusId(own), own, "Axiboard's own ids are kept");
  assert.equal(opencode.statusId('ses_' + 'a'.repeat(28)), 'ses_' + 'a'.repeat(28), '32 characters');
  assert.equal(opencode.statusId('ses_' + 'a'.repeat(29)), hashed('ses_' + 'a'.repeat(29)), '33 characters');
  assert.equal(opencode.statusId('ses_a/b'), hashed('ses_a/b'));
  assert.equal(opencode.statusId('a.b+c-d_e'), 'a.b+c-d_e');
  assert.equal(opencode.statusId(''), null);
  assert.equal(opencode.statusId(null), null);
});

test("OSC 7501 queries, other programs' records and junk are ignored", () => {
  assert.equal(opencode.parseStatusReport('?'), null);
  assert.equal(opencode.parseStatusReport('state=working:app=someone-else'), null);
  assert.equal(opencode.parseStatusReport('state=dancing:app=opencode'), null);
  assert.equal(opencode.parseStatusReport(''), null);
});

test('a title cut off mid-record is dropped, not garbled', () => {
  // main.js keeps the first 120 characters of an OSC payload.
  const report = opencode.parseStatusReport(`state=working:app=opencode:title=${b64('x'.repeat(200)).slice(0, 61)}`);
  assert.equal(report.state, 'busy');
  assert.equal(report.title, null);
});

// --- launch ---

test('a new session is started on the id Axiboard chose, with its first prompt', () => {
  assert.deepEqual(opencode.buildLaunchArgs({ sessionId: 'ses_x', isNew: true, options: { initialPrompt: 'Fix the login' } }), ['--session', 'ses_x', '--prompt', 'Fix the login']);
  assert.deepEqual(opencode.buildLaunchArgs({ sessionId: 'ses_x', isNew: true, options: null }), ['--session', 'ses_x']);
});

test('a resumed session is opened by id, with its next message when it is given one', () => {
  assert.deepEqual(opencode.buildLaunchArgs({ sessionId: 'ses_x', isNew: false, options: { initialPrompt: 'Go on' } }), ['--session', 'ses_x', '--prompt', 'Go on']);
});

test("skipping permissions is OpenCode's --auto; Claude-only options are ignored", () => {
  assert.deepEqual(
    opencode.buildLaunchArgs({
      sessionId: 'ses_x',
      isNew: false,
      options: {
        dangerouslySkipPermissions: true,
        permissionMode: 'plan',
        addDirs: '/a,/b',
        model: 'opus',
        worktree: true,
        chrome: true,
      },
    }),
    ['--session', 'ses_x', '--auto'],
  );
});

test("new ids have OpenCode's shape and sort newest first, like its own", () => {
  const ids = Array.from({ length: 50 }, () => opencode.newSessionId());
  for (const sid of ids) assert.match(sid, /^ses_[0-9a-f]{12}[0-9A-Za-z]{14}$/);
  assert.equal(new Set(ids).size, ids.length);
  // Descending: an id made later sorts before one made earlier.
  const sorted = [...ids].sort();
  assert.deepEqual(sorted, [...ids].reverse());
});

test("the time part matches OpenCode's generator for a given moment", () => {
  // ~(ms * 0x1000 + counter), low 48 bits, as packages/schema/src/identifier.ts.
  const ms = Date.parse('2026-11-21T09:06:53.228Z');
  const expected = (~(BigInt(ms) * 0x1000n + 1n) & 0xffffffffffffn).toString(16).padStart(12, '0');
  assert.equal(opencode.newSessionId(ms).slice(4, 16), expected);
});

test("fork waits for OpenCode's service: not offered yet", () => {
  assert.equal(opencode.canFork, false);
});

test('a blocked record without its message still says what it waits for', () => {
  // The message comes last in the record and can be cut off with it.
  assert.equal(opencode.parseStatusReport('state=blocked:kind=permission:app=opencode').message, 'Permission needs input');
  assert.equal(opencode.parseStatusReport('state=blocked:kind=question:app=opencode').message, 'Input needs response');
  assert.equal(opencode.parseStatusReport('state=working:app=opencode').message, null);
});
