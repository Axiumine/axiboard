// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent's words in the alerts (session-alerts.ts): the end of a turn and the questions.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { createSessionAlerts, FINISHED_DELAY_MS, ATTENTION_DELAY_MS, WORDS_DELAY_MS } = require(paths.file('session-alerts'));

const FIXED = 'Finished and is waiting for you';
const settle = () => new Promise((resolve) => setImmediate(resolve));

function harness({ off = new Set(), looking = new Set(), cliTitles = {} } = {}) {
  const events = [];
  const shown = [];
  const recorded = [];
  const reworded = [];
  const reads = [];
  const timers = new Map();
  let clock = 1000;
  let nextTimer = 1;
  const alerts = createSessionAlerts({
    emit: (channel, ...args) => events.push([channel, ...args]),
    titleOf: (id) => `Session ${id}`,
    isLooking: (id) => looking.has(id),
    onPhone: () => false,
    show: (alert) => shown.push(alert),
    close: () => {},
    record: (alert) => recorded.push(alert),
    reword: (alert) => reworded.push(alert),
    cliTitleOf: (id) => cliTitles[id],
    quotes: (where) => !off.has(where),
    lastSaid: (id, since) => new Promise((resolve, reject) => reads.push({ id, since, resolve, reject })),
    now: () => clock,
    setTimer: (run, delay) => {
      timers.set(nextTimer, { run, at: clock + delay });
      return nextTimer++;
    },
    clearTimer: (id) => timers.delete(id),
  });
  const send = (channel, ...args) => alerts.eventSink(channel, args);
  const advance = (ms) => {
    clock += ms;
    for (const [id, timer] of [...timers])
      if (timer.at <= clock) {
        timers.delete(id);
        timer.run();
      }
  };
  const end = (id) => {
    send('cli-busy-state', id, true);
    send('cli-busy-state', id, false);
    advance(FINISHED_DELAY_MS);
  };
  const bodies = () => events.filter(([channel]) => channel === 'session-alert').map(([, alert]) => alert.body);
  return { alerts, send, advance, end, bodies, events, shown, recorded, reworded, reads, looking };
}

test('the end of a turn waits for what the agent said in it, and says it once', async () => {
  const h = harness();
  h.send('cli-busy-state', 'a', true);
  h.advance(5000);
  // Busy again while busy is the same turn.
  h.send('cli-busy-state', 'a', true);
  h.send('cli-busy-state', 'a', false);
  h.advance(FINISHED_DELAY_MS);
  assert.deepEqual([h.reads.map((read) => [read.id, read.since]), h.bodies()], [[['a', 1000]], []]);
  h.reads[0].resolve('All  done,\npassword=hunter2.');
  await settle();
  assert.deepEqual(h.bodies(), ['All done, password=***']);
  assert.equal(h.shown[0].body, 'All done, password=***');
  assert.equal(h.recorded[0].body, 'All done, password=***');
  // The CLI's own notice, a minute later, says nothing new.
  h.advance(60_000);
  h.send('terminal-notification', 'a', 'Claude Code · Title: All done', 'idle');
  h.advance(FINISHED_DELAY_MS);
  assert.equal(h.bodies().length, 1);
});

test('the fixed sentence when there is nothing to read, or the read fails', async () => {
  const h = harness();
  h.end('empty');
  h.end('broken');
  h.reads[0].resolve('');
  h.reads[1].reject(new Error('gone'));
  // A turn too quick to show as busy has no start to read from.
  h.send('terminal-notification', 'quick', 'done', 'idle');
  h.advance(FINISHED_DELAY_MS);
  await settle();
  assert.deepEqual(h.bodies(), [FIXED, FIXED, FIXED]);
  assert.equal(h.reads.length, 2);
});

test('nothing is read for an alert that is not said, nor with the words off everywhere', () => {
  const unheard = harness({ looking: new Set(['a']) });
  unheard.end('a');
  const silent = harness({ off: new Set(['computer', 'phone']) });
  silent.end('b');
  assert.deepEqual([unheard.reads, silent.reads, silent.bodies()], [[], [], [FIXED]]);
});

test('what happens while the transcript is read comes first', async () => {
  const h = harness();
  h.end('working');
  h.end('asking');
  h.end('seen');
  h.end('looked');
  h.end('renamed');
  h.send('cli-busy-state', 'working', true);
  h.send('terminal-notification', 'asking', 'Allow Bash?', 'attention');
  h.alerts.read('seen');
  h.looking.add('looked');
  h.send('session-detected', 'renamed', 'real');
  for (const read of h.reads) read.resolve('Done');
  await settle();
  h.advance(ATTENTION_DELAY_MS);
  assert.deepEqual(
    h.alerts.snapshot().map((alert) => [alert.sessionId, alert.body]),
    [
      ['asking', 'Allow Bash?'],
      ['real', 'Done'],
    ],
  );
});

test('the words off in one place: the fixed sentence there only', async () => {
  for (const where of ['computer', 'phone']) {
    const h = harness({ off: new Set([where]) });
    h.end('a');
    h.reads[0].resolve('Done');
    await settle();
    const phone = where === 'phone' ? FIXED : 'Done';
    const computer = where === 'computer' ? FIXED : 'Done';
    // The centre keeps the words: it takes them out for whoever lists them.
    assert.deepEqual([h.bodies()[0], h.alerts.snapshot()[0].body, h.shown[0].body, h.recorded[0].body], [phone, phone, computer, 'Done'], where);
  }
});

test('questions and permissions are cleaned, masked, and fixed where the words are off', () => {
  const h = harness({ off: new Set(['phone']) });
  h.send('terminal-notification', 'a', 'Claude Code · Deploy: Run\x07 curl -u me:secret123 ?', 'attention');
  h.advance(ATTENTION_DELAY_MS);
  assert.equal(h.shown[0].body, 'Run curl -u me:*** ?');
  assert.deepEqual(h.bodies(), ['Needs your input']);
});

test('a question of control characters only is the generic sentence', () => {
  const h = harness();
  h.send('terminal-notification', 'a', '\x07 \x00', 'attention');
  h.advance(WORDS_DELAY_MS);
  assert.deepEqual(h.bodies(), ['Needs your input']);
});

test('a question raised without its words waits for them, and is said once with them', () => {
  const h = harness();
  h.send('terminal-notification', 'a', '', 'attention');
  h.advance(6000);
  assert.deepEqual(h.bodies(), []);
  h.send('terminal-notification', 'a', 'Which color?', null);
  h.advance(ATTENTION_DELAY_MS);
  assert.deepEqual([h.bodies(), h.shown.length, h.reworded], [['Which color?'], 1, []]);
  h.advance(WORDS_DELAY_MS);
  assert.equal(h.bodies().length, 1);
});

test('words that never come leave the generic sentence, said after the wait', () => {
  const h = harness();
  h.send('terminal-notification', 'a', '', 'attention');
  h.advance(WORDS_DELAY_MS - 1);
  assert.deepEqual(h.bodies(), []);
  h.advance(1);
  assert.deepEqual(h.bodies(), ['Needs your input']);
});

test('words that come after a question was said are kept, and it is not said again', () => {
  const h = harness();
  h.send('terminal-notification', 'b', 'Needs your input', 'attention');
  h.advance(WORDS_DELAY_MS);
  h.send('terminal-notification', 'b', 'Which size?', 'attention');
  h.advance(ATTENTION_DELAY_MS);
  assert.deepEqual([h.bodies(), h.shown.length], [['Needs your input'], 1]);
  assert.deepEqual(
    h.reworded.map((alert) => alert.body),
    ['Which size?'],
  );
  // A phone that connects now gets the words.
  assert.equal(h.alerts.snapshot()[0].body, 'Which size?');
  // What is said in words stays.
  h.send('terminal-notification', 'b', 'Something else', null);
  assert.equal(h.reworded.length, 1);
});

test('the notice of a session whose title holds a colon loses all of it', () => {
  const h = harness({ cliTitles: { a: 'Fix: login page' } });
  h.send('terminal-notification', 'a', '', 'attention');
  h.send('terminal-notification', 'a', 'Claude Code · Fix: login page: Which size?', null);
  h.send('terminal-notification', 'b', 'Claude Code · Deploy: Which one?', 'attention');
  h.advance(ATTENTION_DELAY_MS);
  assert.deepEqual(h.bodies(), ['Which size?', 'Which one?']);
});

test('words that come for no standing question, or are none, change nothing', () => {
  const h = harness();
  h.send('terminal-notification', 'nobody', 'Hello?', null);
  h.send('terminal-notification', 'a', '', 'attention');
  h.advance(WORDS_DELAY_MS);
  h.send('terminal-notification', 'a', '', null);
  // The generic sentence again is no news.
  h.send('terminal-notification', 'a', '', 'attention');
  h.send('mcp-open-diff', 'd', 'diff-1', { oldFilePath: 'a.ts' });
  h.send('terminal-notification', 'd', 'Words', null);
  h.advance(WORDS_DELAY_MS);
  // Read: more words do not bring it back.
  h.alerts.read('a');
  h.send('terminal-notification', 'a', 'Late words', null);
  h.advance(WORDS_DELAY_MS);
  assert.deepEqual([h.reworded, h.bodies()], [[], ['Needs your input', 'Wants to change a.ts']]);
});

test('a question not said, because someone looks, is not said by its words either', () => {
  const h = harness({ looking: new Set(['a']) });
  h.send('terminal-notification', 'a', '', 'attention');
  h.advance(WORDS_DELAY_MS);
  h.send('terminal-notification', 'a', 'Which color?', null);
  assert.deepEqual([h.bodies(), h.reworded], [[], []]);
});

test('the generic sentence does not replace a question that waits with its words', () => {
  const h = harness();
  h.send('terminal-notification', 'a', 'Which color?', 'attention');
  h.send('terminal-notification', 'a', '', 'attention');
  h.advance(WORDS_DELAY_MS);
  assert.deepEqual(h.bodies(), ['Which color?']);
});

test('late words are not said again with the computer or the phone off either', () => {
  // The centre takes them; what it lists is worded for who asks.
  for (const where of ['computer', 'phone']) {
    const h = harness({ off: new Set([where]) });
    h.send('terminal-notification', 'a', '', 'attention');
    h.advance(WORDS_DELAY_MS);
    h.send('terminal-notification', 'a', 'Which color?', null);
    assert.deepEqual([h.bodies().length, h.shown.length, h.reworded.length], [1, 1, 1], where);
  }
});

test('with the words off everywhere a question does not wait for them', () => {
  const h = harness({ off: new Set(['computer', 'phone']) });
  h.send('terminal-notification', 'a', '', 'attention');
  h.advance(ATTENTION_DELAY_MS);
  assert.deepEqual(h.bodies(), ['Needs your input']);
});
