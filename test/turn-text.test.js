// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the agent said at the end of a turn (turn-text.ts), of entries as each CLI's harness makes them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { createTurnText, RETRY_AFTER_MS, DEADLINE_MS } = require(paths.file('turn-text'));
const { getHarness } = require(paths.file('harnesses'));
const { runTranscriptRequest } = require(paths.file('transcript-ops'));

const SINCE = Date.parse('2026-01-01T10:00:00Z');
const at = seconds => new Date(SINCE + seconds * 1000).toISOString();
const entry = (type, seconds, content, more) => ({ type, timestamp: at(seconds), message: { role: type, content }, ...more });
const asked = (seconds, text = 'Go') => entry('user', seconds, text, { origin: { kind: 'human' } });
const said = (seconds, text, more) => entry('assistant', seconds, [{ type: 'text', text }], more);
const called = seconds => entry('assistant', seconds, [{ type: 'tool_use', id: 't', name: 'Bash', input: {} }]);
const returned = seconds => entry('user', seconds, [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }]);

/** Reads the transcripts given in order, the last one from then on; the pauses are only counted. */
function reader(reads, { runtime = 'claude', row = { sessionId: 's', runtime } } = {}) {
  const pauses = [];
  let looks = 0;
  const lastSaid = createTurnText({
    row: () => row,
    transcripts: {
      recent: async () => {
        const next = reads[Math.min(looks++, reads.length - 1)];
        if (next instanceof Error) throw next;
        return { entries: next, complete: true };
      },
    },
    pause: async (ms) => { pauses.push(ms); },
  });
  return { read: () => lastSaid('s', SINCE), pauses };
}

test('the answer of the turn, not what was said before the tools or in an earlier turn', async () => {
  const entries = [asked(-60), said(-50, 'Earlier answer'), asked(0), said(1, 'Let me look'), called(2), returned(3), said(4, 'All tests pass'), null];
  assert.equal(await reader([entries]).read(), 'All tests pass');
});

test('an answer written late is waited for', async () => {
  const before = [said(-50, 'Earlier answer'), asked(0)];
  const running = [...before, said(1, 'Let me look'), called(2)];
  const h = reader([before, new Error('half written'), running, [...running, returned(3), said(4, 'Fixed')]]);
  assert.equal(await h.read(), 'Fixed');
  assert.deepEqual(h.pauses, RETRY_AFTER_MS);
});

test('nothing, after a few looks, when the turn has no answer: no earlier one is given', async () => {
  for (const entries of [
    [said(-50, 'Earlier answer'), asked(0)],
    [asked(0), said(1, 'Let me look'), called(2), returned(3)],
    [asked(0), entry('assistant', 1, [{ type: 'thinking', thinking: 'hm' }])],
    [asked(0), said(1, 'partial'), asked(2, '[Request interrupted by user]')],
    [asked(0), said(1, 'a subagent\'s', { isSidechain: true })],
    [said(1, 'no time', { timestamp: undefined })],
    [asked(0), said(1, '  ')],
    [said(1, '  ')],
  ]) {
    const h = reader([entries]);
    assert.equal(await h.read(), '', JSON.stringify(entries));
    assert.deepEqual(h.pauses, RETRY_AFTER_MS);
  }
});

test('a session with no transcript yet, or a read that keeps failing, gives nothing', async () => {
  assert.equal(await reader([[said(1, 'x')]], { row: null }).read(), '');
  assert.equal(await reader([new Error('gone')]).read(), '');
});

test('an error that ended the turn is said alone', async () => {
  const entries = [asked(0), said(1, 'Working on it'), said(1, 'Credit balance is too low', { isApiErrorMessage: true })];
  assert.equal(await reader([entries]).read(), 'Credit balance is too low');
});

test('an answer given as plain text, by a session with no CLI of its own recorded', async () => {
  const h = reader([[asked(0), entry('assistant', 1, 'Plain answer')]], { row: { sessionId: 's' } });
  assert.equal(await h.read(), 'Plain answer');
});

test('Codex: its final message, from its rollout', async () => {
  const item = (seconds, payload) => ({ timestamp: at(seconds), type: 'response_item', payload });
  const entries = getHarness('codex').toViewerEntries([
    item(0, { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Go' }] }),
    item(1, { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Committed the change' }] }),
    { timestamp: at(2), type: 'event_msg', payload: { type: 'task_complete' } },
  ]);
  assert.equal(await reader([entries], { runtime: 'codex' }).read(), 'Committed the change');
});

test('OpenCode: its answer, and why it failed when it did', async () => {
  const row = (seconds, type, data) => ({ type, time_created: SINCE + seconds * 1000, data });
  const read = (data) => reader([getHarness('opencode').toViewerEntries([
    row(0, 'user', { text: 'Go' }), row(1, 'assistant', data),
  ])], { runtime: 'opencode' }).read();
  assert.equal(await read({ content: [{ type: 'text', text: 'Updated the docs' }] }), 'Updated the docs');
  assert.equal(await read({ content: [{ type: 'text', text: 'Trying' }], error: { message: 'Rate limit reached' } }), 'Rate limit reached');
});

test('the alert does not wait for a read that never ends', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const lastSaid = createTurnText({ row: () => ({ sessionId: 's' }), transcripts: { recent: () => new Promise(() => {}) } });
  const got = lastSaid('s', SINCE);
  t.mock.timers.tick(DEADLINE_MS);
  assert.equal(await got, '');
});

test('the pauses between the looks are real ones, unless others are given', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let looks = 0;
  const lastSaid = createTurnText({
    row: () => ({ sessionId: 's' }),
    transcripts: { recent: async () => ({ entries: ++looks > 1 ? [said(1, 'Late')] : [], complete: true }) },
  });
  const got = lastSaid('s', SINCE);
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(RETRY_AFTER_MS[0]);
  assert.equal(await got, 'Late');
});

test('Claude Code: the answer, read from the end of its transcript file as the worker reads it', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'turn-text-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sessionFile = path.join(dir, 's.jsonl');
  const lines = [
    asked(0), said(1, 'Let me look'), called(2), returned(3), said(4, 'All tests pass'),
    { type: 'system', timestamp: at(5), content: 'hook' },
  ];
  fs.writeFileSync(sessionFile, lines.map(line => `${JSON.stringify(line)}\n`).join(''));
  const lastSaid = createTurnText({
    row: () => ({ sessionId: 's', folder: 'f', runtime: 'claude', sessionFile }),
    transcripts: { recent: (row, messages) => runTranscriptRequest({ op: 'recent', row, messages }, getHarness) },
  });
  assert.equal(await lastSaid('s', SINCE), 'All tests pass');
});
