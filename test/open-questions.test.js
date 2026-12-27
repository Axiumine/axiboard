// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// open-questions.ts: which sessions are read for a question they wait on, when what was read is used again, and what
// the windows are given.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createOpenQuestions, registerOpenQuestions, MAX_DISMISSED } = require(srcPaths.file('open-questions'));

const asked = (callId, at = 10, text = 'Which one?') => ({ callId, text, more: 0, at });

function world(live) {
  const w = {
    live: new Map(Object.entries(live)),
    rows: {},
    meta: {},
    saved: {},
    reads: [],
    answers: {},
    settings: { showOpenQuestions: true, agentTextComputer: true },
  };
  w.questions = createOpenQuestions({
    sessions: { all: () => w.live, row: (id) => (id in w.rows ? w.rows[id] : { sessionId: id }), meta: (id) => w.meta[id] },
    transcripts: {
      openQuestion: async (row, since, stamp) => {
        w.reads.push([row.sessionId, since, stamp]);
        const answer = w.answers[row.sessionId];
        if (answer instanceof Error) throw answer;
        return answer ?? { stamp: '1', question: null };
      },
    },
    about: (id) => ({ session: id === 'nameless' ? '' : `Session ${id}`, project: 'Shop' }),
    settings: () => w.settings,
    store: {
      getSetting: (key) => w.saved[key] ?? null,
      setSetting: (key, value) => {
        w.saved[key] = value;
      },
    },
  });
  w.ids = async () => (await w.questions.list()).map((one) => one.sessionId);
  w.read = () => w.reads.splice(0).map(([id]) => id);
  return w;
}

test('the open questions of the live sessions, the newest first, with their session and project', async () => {
  const w = world({ a: { _openedAt: 5 }, nameless: { runtime: 'opencode' } });
  w.answers.a = { stamp: '1', question: asked('q1', 10) };
  w.answers.nameless = { stamp: '', question: { ...asked('q2', 20), more: 3 } };
  assert.deepEqual(await w.questions.list(), [
    { sessionId: 'nameless', callId: 'q2', session: 'A session', project: 'Shop', text: 'Which one?', more: 3, at: 20 },
    { sessionId: 'a', callId: 'q1', session: 'Session a', project: 'Shop', text: 'Which one?', more: 0, at: 10 },
  ]);
  assert.deepEqual(w.reads, [
    ['a', 5, ''],
    ['nameless', 0, ''],
  ]);
});

test('only a CLI that may ask, that runs, is not archived and is in the cache is read', async () => {
  const w = world({ codex: { runtime: 'codex' }, shell: { isPlainTerminal: true }, gone: { exited: true }, old: {}, unknown: {}, a: { runtime: 'claude' } });
  w.meta.old = { archived: 1 };
  w.rows.unknown = null;
  await w.questions.list();
  assert.deepEqual(w.read(), ['a']);
});

test('one that works and asks nothing is not read, and its question goes', async () => {
  const w = world({ a: {} });
  w.answers.a = { stamp: '1', question: asked('q1') };
  assert.deepEqual(await w.ids(), ['a']);
  w.live.set('a', { _cliBusy: true });
  w.read();
  assert.deepEqual(await w.ids(), []);
  assert.deepEqual(w.read(), []);
  w.live.set('a', { _cliBusy: true, _needsAttention: true });
  assert.deepEqual(await w.ids(), ['a']);
  assert.deepEqual(w.reads, [['a', 0, '']], 'read from the start again');
});

test('a file is asked about with the stamp of the last read, and what was found holds while it is the same', async () => {
  const w = world({ a: {} });
  w.answers.a = { stamp: '0' };
  assert.deepEqual(await w.ids(), [], 'nothing known yet');
  w.answers.a = { stamp: '1', question: asked('q1') };
  await w.ids();
  w.answers.a = { stamp: '1' };
  assert.deepEqual(await w.ids(), ['a']);
  assert.deepEqual(
    w.reads.map(([, , stamp]) => stamp),
    ['', '0', '1'],
  );
});

test('a stopped session is asked about every time, so a question with no signal is found', async () => {
  const w = world({ a: { runtime: 'opencode' } });
  w.answers.a = { stamp: '1:1', question: null };
  assert.deepEqual(await w.ids(), []);
  w.answers.a = { stamp: '2:2', question: asked('q1') };
  assert.deepEqual(await w.ids(), ['a']);
  assert.deepEqual(
    w.reads.map(([, , stamp]) => stamp),
    ['', '1:1'],
  );
});

test('a session that is closed is read afresh if it comes back', async () => {
  const w = world({ a: {} });
  await w.ids();
  w.live.clear();
  await w.ids();
  w.live.set('a', {});
  await w.ids();
  assert.deepEqual(
    w.reads.map(([, , stamp]) => stamp),
    ['', ''],
  );
});

test('a session that cannot be read does not take the others away', async () => {
  const w = world({ a: {}, b: {} });
  w.answers.a = new Error('not indexed yet');
  w.answers.b = { stamp: '1', question: asked('q2') };
  assert.deepEqual(await w.ids(), ['b']);
});

test('turned off, nothing is read and nothing is listed', async () => {
  const w = world({ a: {} });
  w.answers.a = { stamp: '1', question: asked('q1') };
  w.settings.showOpenQuestions = false;
  assert.deepEqual(await w.questions.list(), []);
  assert.deepEqual(w.reads, []);
});

test("the words are masked, and left out when the agent's words are off", async () => {
  const w = world({ a: {} });
  w.answers.a = { stamp: '1', question: asked('q1', 10, 'Use token=hunter2secret?') };
  assert.equal((await w.questions.list())[0].text, 'Use token=***');
  w.settings.agentTextComputer = false;
  assert.equal((await w.questions.list())[0].text, 'Needs your input');
});

test('a dismissed call stays out, and only the last ones dismissed are kept', async () => {
  const w = world({ a: {} });
  w.answers.a = { stamp: '1', question: asked('q1') };
  for (const bad of [undefined, 7, '']) w.questions.dismiss(bad);
  assert.deepEqual(w.saved, {});
  w.questions.dismiss('q1');
  w.questions.dismiss('q1');
  assert.deepEqual(w.saved.dismissedQuestions, ['q1']);
  assert.deepEqual(await w.ids(), []);
  for (let i = 0; i < MAX_DISMISSED; i++) w.questions.dismiss(`x${i}`);
  assert.equal(w.saved.dismissedQuestions.length, MAX_DISMISSED);
  assert.deepEqual(await w.ids(), ['a'], 'the oldest one is forgotten');
});

test('the windows list, dismiss and open', async () => {
  const handlers = new Map();
  const did = [];
  const questions = { list: () => 'the list', dismiss: (id) => did.push(['dismiss', id]) };
  registerOpenQuestions({ handle: (channel, fn) => handlers.set(channel, fn) }, questions, (id) => {
    did.push(['open', id]);
    return id === 'a';
  });
  const ask = (channel, ...args) => handlers.get(channel)({}, ...args);
  assert.equal(ask('get-open-questions'), 'the list');
  ask('dismiss-open-question', 'q1');
  assert.deepEqual(ask('open-question-session', 'a'), { opened: true });
  assert.deepEqual(ask('open-question-session', 'b'), { opened: false });
  assert.deepEqual(ask('open-question-session', 7), { opened: false });
  assert.deepEqual(did, [
    ['dismiss', 'q1'],
    ['open', 'a'],
    ['open', 'b'],
  ]);
});

test('who asks for the dismissed ones too gets them, marked', async () => {
  const w = world({ a: {}, b: {} });
  w.answers.a = { stamp: '1', question: asked('q1', 10) };
  w.answers.b = { stamp: '1', question: asked('q2', 20) };
  w.questions.dismiss('q1');
  assert.deepEqual(
    (await w.questions.list(true)).map(({ callId, isDismissed }) => [callId, isDismissed]),
    [
      ['q2', undefined],
      ['q1', true],
    ],
  );
  assert.deepEqual(
    (await w.questions.list()).map(({ callId }) => callId),
    ['q2'],
  );
  const handlers = new Map();
  registerOpenQuestions({ handle: (channel, fn) => handlers.set(channel, fn) }, { list: (with_) => with_, dismiss() {} }, () => true);
  assert.deepEqual(
    [true, undefined, 'yes'].map((value) => handlers.get('get-open-questions')({}, value)),
    [true, false, false],
  );
});
