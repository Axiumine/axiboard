// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { markBusy, markIdle, applyStatusReport } = require(srcPaths.file('cli-state'));

test('busy is raised once, and clears a pending attention', () => {
  const session = { _needsAttention: true, _oscIdle: true };
  assert.equal(markBusy(session), true);
  assert.deepEqual(session, { _cliBusy: true, _oscIdle: false, _needsAttention: false });
  assert.equal(markBusy(session), false, 'already busy: nothing to announce');
});

test('idle only follows busy', () => {
  const session = {};
  assert.equal(markIdle(session), false);
  markBusy(session);
  assert.equal(markIdle(session), true);
  assert.equal(session._cliBusy, false);
  assert.equal(session._oscIdle, true);
  assert.equal(markIdle(session), false);
});

test('a working report makes the session busy, an idle one ends the turn', () => {
  const session = {};
  assert.deepEqual(applyStatusReport(session, { state: 'busy' }), [['cli-busy-state', true]]);
  assert.deepEqual(applyStatusReport(session, { state: 'busy' }), [], 'repeated reports change nothing');
  assert.deepEqual(applyStatusReport(session, { state: 'idle' }), [['cli-busy-state', false]]);
  assert.deepEqual(applyStatusReport(session, { state: 'idle' }), []);
});

test('a blocked report asks for attention once, and the turn stops spinning', () => {
  const session = {};
  applyStatusReport(session, { state: 'busy' });
  assert.deepEqual(applyStatusReport(session, { state: 'attention', message: 'Permission needs input' }), [
    ['terminal-notification', 'Permission needs input', 'attention'],
    ['cli-busy-state', false],
  ]);
  assert.equal(session._needsAttention, true);
  // The record is sent again on every change elsewhere: still one notification.
  assert.deepEqual(applyStatusReport(session, { state: 'attention', message: 'Permission needs input' }), []);
  // Answered: back to work, which clears the attention.
  assert.deepEqual(applyStatusReport(session, { state: 'busy' }), [
    ['terminal-notification', '', 'answered'],
    ['cli-busy-state', true],
  ]);
  assert.equal(session._needsAttention, false);
  // A later block is a new one.
  assert.equal(applyStatusReport(session, { state: 'attention', message: 'Input needs response' })[0][1], 'Input needs response');
});

test("only a session's own status records count, and the TUI's idle one", () => {
  const { isOwnStatusReport } = require(srcPaths.file('cli-state'));
  const record = (state, id = null) => ({ state, id });
  // The TUI's record sums up every session it has open: its work or question may be another session's.
  assert.equal(isOwnStatusReport(record('busy'), 'ses_a'), false);
  assert.equal(isOwnStatusReport(record('attention'), 'ses_a'), false);
  // With nothing pending anywhere, this session is not working either.
  assert.equal(isOwnStatusReport(record('idle'), 'ses_a'), true);
  for (const state of ['busy', 'attention', 'idle']) {
    assert.equal(isOwnStatusReport(record(state, 'ses_a'), 'ses_a'), true, state);
    assert.equal(isOwnStatusReport(record(state, 'ses_b'), 'ses_a'), false, `${state} of another session`);
    assert.equal(isOwnStatusReport(record(state, 'ses_a'), null), false, `${state}, before this session's id is known`);
  }
  assert.equal(isOwnStatusReport(record('idle'), null), true);
  assert.equal(isOwnStatusReport(record('busy'), null), false);
});

test('a report that needs attention without words asks for input in its own', () => {
  const session = {};
  assert.deepEqual(applyStatusReport(session, { state: 'attention' }), [['terminal-notification', 'Needs your input', 'attention']]);
});

test('the sequences in the output are read in their order, and a start that never ends is carried only while it can still be a record', () => {
  const { oscSequences, unfinishedEscape } = require(srcPaths.file('cli-state'));
  assert.deepEqual(oscSequences('a\x1b]7501;busy\x07b\x1b]9;4;0;\x1b\\c\x1b]0;\x07'), [
    { code: '7501', payload: 'busy' },
    { code: '9', payload: '4;0;' },
    { code: '0', payload: '' },
  ]);
  assert.deepEqual(oscSequences('out\x1b]7501;bus'), []);
  assert.equal(unfinishedEscape('\x1b]0;whole\x1b\\out\x1b'), '\x1b', 'a finished one before it is not read again');
  for (const start of ['\x1b', '\x1b]', '\x1b]75', '\x1b]7501;bus', '\x1b]0;a title\x1b', '\x1b[', '\x1b[?10']) {
    assert.equal(unfinishedEscape(`\x1b]0;whole\x07out${start}`), start, JSON.stringify(start));
  }
  for (const whole of ['', 'plain', '\x1b]0;whole\x07', '\x1b]0;whole\x1b\\', '\x1b[?1049h', '\x1b[0mred', '\x1b]0;broken off\x1b[2J', `\x1b]52;c;${'x'.repeat(5000)}`]) {
    assert.equal(unfinishedEscape(whole), '', JSON.stringify(whole.slice(0, 20)));
  }
});

test('a question the CLI drops, with no work after it, ends the attention and says so', () => {
  const session = {};
  applyStatusReport(session, { state: 'attention' });
  assert.deepEqual(applyStatusReport(session, { state: 'idle' }), [['terminal-notification', '', 'answered']]);
  assert.equal(session._needsAttention, false);
  assert.deepEqual(applyStatusReport(session, { state: 'idle' }), [], 'said once');
});

test("a session's own record moves only the attention: busy and idle are told elsewhere", () => {
  const session = { _cliBusy: true };
  const own = (state) => applyStatusReport(session, { state, own: true });
  assert.deepEqual(own('other'), []);
  assert.deepEqual(own('attention'), [['terminal-notification', 'Needs your input', 'attention']]);
  assert.equal(session._cliBusy, true, 'a question answered at once does not end the turn');
  assert.deepEqual(own('other'), [['terminal-notification', '', 'answered']], 'the alert goes');
  assert.deepEqual([session._cliBusy, session._needsAttention], [true, false]);
  assert.equal(require(srcPaths.file('cli-state')).isOwnStatusReport({ state: 'attention', own: true }, null), true);
});

test('work reported while the question still stands does not take its mark away', () => {
  const session = {};
  applyStatusReport(session, { state: 'attention', own: true });
  assert.equal(markBusy(session), true);
  assert.equal(session._needsAttention, true);
  applyStatusReport(session, { state: 'other', own: true });
  assert.equal(session._needsAttention, false);
});
