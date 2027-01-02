// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSessionAlerts, FINISHED_DELAY_MS, ATTENTION_DELAY_MS } = require(srcPaths.file('session-alerts'));

function harness({ looking = new Set(), onPhone = new Set(), off = new Set(), unread = new Set() } = {}) {
  const events = [];
  const recorded = [];
  const seen = [];
  const shown = new Map();
  const timers = new Map();
  let clock = 0;
  let nextTimer = 1;
  const alerts = createSessionAlerts({
    emit: (...event) => events.push(event),
    titleOf: (id) => (id === 'untitled' ? '' : `Session ${id}`),
    isLooking: (id) => looking.has(id),
    onPhone: (id) => onPhone.has(id),
    show: (alert) => shown.set(alert.sessionId, alert),
    close: (id) => shown.delete(id),
    wanted: (kind) => !off.has(kind),
    record: (alert) => recorded.push(alert),
    seen: (id) => {
      seen.push(id);
      unread.delete(id);
    },
    unreadSessions: () => [...unread],
    now: () => clock,
    setTimer: (run, delay) => {
      timers.set(nextTimer, { run, at: clock + delay });
      return nextTimer++;
    },
    clearTimer: (id) => timers.delete(id),
  });
  const send = (channel, ...args) => alerts.eventSink(channel, args);
  function advance(ms) {
    clock += ms;
    for (const [id, timer] of [...timers]) {
      if (timer.at > clock) continue;
      timers.delete(id);
      timer.run();
    }
  }
  const said = () => events.filter(([channel]) => channel === 'session-alert').map(([, alert]) => alert);
  const turn = (id) => {
    send('cli-busy-state', id, true);
    send('cli-busy-state', id, false);
  };
  return { alerts, send, advance, said, events, shown, looking, onPhone, turn, recorded, seen };
}

test('a turn that ends is announced once, after a moment', () => {
  const h = harness();
  h.turn('a');
  h.advance(FINISHED_DELAY_MS - 1);
  assert.deepEqual(h.said(), []);
  h.advance(1);
  assert.deepEqual(h.said(), [{ sessionId: 'a', kind: 'finished', body: 'Finished and is waiting for you', title: 'Session a', at: FINISHED_DELAY_MS }]);
  assert.equal(h.shown.size, 1);
  // The CLI's own "waiting for your input" a minute later says nothing new.
  h.send('terminal-notification', 'a', 'Claude is waiting for your input', 'idle');
  h.advance(60_000);
  assert.equal(h.said().length, 1);
});

test('a CLI that goes idle between two steps is not announced', () => {
  const h = harness();
  h.turn('a');
  h.advance(200);
  h.send('cli-busy-state', 'a', true);
  h.advance(10_000);
  assert.deepEqual(h.said(), []);
});

test('only a session that was working can finish', () => {
  const h = harness();
  h.send('cli-busy-state', 'a', false);
  h.advance(10_000);
  assert.deepEqual(h.said(), []);
});

test('a turn too quick to show as busy is announced from its notification', () => {
  const h = harness();
  h.send('terminal-notification', 'a', 'done', 'idle');
  h.advance(FINISHED_DELAY_MS);
  assert.equal(h.said()[0].kind, 'finished');
});

test('a question replaces the end of the turn, whichever is said first', () => {
  for (const first of ['idle', 'question']) {
    const h = harness();
    h.send('cli-busy-state', 'a', true);
    if (first === 'idle') h.send('cli-busy-state', 'a', false);
    h.send('terminal-notification', 'a', 'Action Required', 'attention');
    h.send('terminal-notification', 'a', 'Claude needs your permission to use Bash', 'attention');
    if (first === 'question') h.send('cli-busy-state', 'a', false);
    h.advance(10_000);
    assert.equal(h.said().length, 1, first);
    assert.equal(h.said()[0].kind, 'attention');
    assert.equal(h.said()[0].body, 'Claude needs your permission to use Bash');
  }
});

test('a repeat of a question that stands says nothing', () => {
  const h = harness();
  h.send('terminal-notification', 'a', 'Approval requested: ls', 'attention');
  h.advance(ATTENTION_DELAY_MS);
  h.send('terminal-notification', 'a', 'Approval requested: ls', 'attention');
  h.advance(10_000);
  assert.equal(h.said().length, 1);
});

test('nothing is said of a session in front here or on a phone', () => {
  const h = harness({ looking: new Set(['a']), onPhone: new Set(['b']) });
  h.turn('a');
  h.turn('b');
  h.send('terminal-notification', 'a', 'needs you', 'attention');
  h.advance(10_000);
  assert.deepEqual(h.said(), []);
  assert.equal(h.shown.size, 0);
});

test('an alert is taken back when the session works again', () => {
  const h = harness();
  h.send('terminal-notification', 'a', 'needs you', 'attention');
  h.advance(ATTENTION_DELAY_MS);
  h.send('cli-busy-state', 'a', true);
  assert.equal(h.shown.size, 0);
  assert.deepEqual(h.events.at(-1), ['session-alert-cleared', 'a']);
  assert.deepEqual(h.alerts.snapshot(), []);
  // And the next turn is announced again.
  h.send('cli-busy-state', 'a', false);
  h.advance(FINISHED_DELAY_MS);
  assert.equal(h.said().at(-1).kind, 'finished');
});

test('an alert is read when the session comes in front', () => {
  const h = harness();
  h.turn('a');
  h.turn('b');
  h.advance(FINISHED_DELAY_MS);
  h.looking.add('a');
  h.alerts.refresh();
  assert.deepEqual(
    h.alerts.snapshot().map((a) => a.sessionId),
    ['b'],
  );
  assert.deepEqual([...h.shown.keys()], ['b']);
});

test('a mark the window drops reads its alert; a mark that never was does nothing', () => {
  const h = harness();
  h.turn('a');
  h.turn('b');
  h.advance(FINISHED_DELAY_MS);
  h.alerts.noticesChanged({ ready: ['a'], attention: [] });
  assert.equal(h.alerts.snapshot().length, 2);
  h.alerts.noticesChanged({ ready: [], attention: [] });
  assert.deepEqual(
    h.alerts.snapshot().map((a) => a.sessionId),
    ['b'],
  );
});

test('a question that is answered or dropped is taken back, and a change to review stands', () => {
  const h = harness();
  h.send('terminal-notification', 'nothing', '', 'answered');
  h.send('terminal-notification', 'a', 'Red or blue?', 'attention');
  h.advance(ATTENTION_DELAY_MS);
  assert.equal(h.shown.size, 1);
  h.send('terminal-notification', 'a', '', 'answered');
  assert.equal(h.shown.size, 0);
  assert.deepEqual(h.events.at(-1), ['session-alert-cleared', 'a']);
  h.send('terminal-notification', 'b', 'Too quick', 'attention');
  h.send('terminal-notification', 'b', '', 'answered');
  h.send('mcp-open-diff', 'c', 'd1', { oldFilePath: '/x/a.txt' });
  h.advance(60_000);
  h.send('terminal-notification', 'c', '', 'answered');
  assert.deepEqual([...h.shown.keys()], ['c']);
  h.turn('e');
  h.advance(FINISHED_DELAY_MS);
  h.send('terminal-notification', 'e', '', 'answered');
  assert.deepEqual([...h.shown.keys()], ['c', 'e'], 'a finished turn is no question');
});

test('a turn that goes on after its question was answered still tells of its end', () => {
  for (const delay of [0, ATTENTION_DELAY_MS]) {
    const h = harness();
    h.send('cli-busy-state', 'a', true);
    h.send('terminal-notification', 'a', 'Red or blue?', 'attention');
    h.advance(delay);
    h.send('terminal-notification', 'a', '', 'answered');
    h.send('cli-busy-state', 'a', false);
    h.advance(FINISHED_DELAY_MS);
    assert.equal(h.said().at(-1).kind, 'finished');
  }
});

test('a change to review is announced and goes when it is answered', () => {
  const h = harness();
  h.send('mcp-open-diff', 'a', 'd1', { oldFilePath: '/work/app/index.js' });
  h.send('terminal-notification', 'a', 'Claude needs your permission', 'attention');
  h.advance(ATTENTION_DELAY_MS);
  assert.equal(h.said().length, 1);
  assert.equal(h.said()[0].body, 'Wants to change index.js');
  assert.equal(h.said()[0].diffId, 'd1');
  h.send('mcp-diff-resolved', 'a', 'other', 'accept');
  assert.equal(h.alerts.snapshot().length, 1);
  h.send('mcp-diff-resolved', 'a', 'd1', 'accept');
  assert.equal(h.alerts.snapshot().length, 0);
});

test('an exit takes back a question and keeps a finished turn', () => {
  const h = harness();
  h.send('terminal-notification', 'asks', 'needs you', 'attention');
  h.turn('done');
  h.send('process-exited', 'done', 0);
  h.advance(FINISHED_DELAY_MS);
  h.send('process-exited', 'asks', 0);
  assert.deepEqual(
    h.alerts.snapshot().map((a) => a.sessionId),
    ['done'],
  );
});

test('an alert follows a session whose id changes', () => {
  const h = harness();
  h.turn('temp');
  h.advance(FINISHED_DELAY_MS);
  h.send('session-detected', 'temp', 'real');
  assert.deepEqual([...h.shown.keys()], ['real']);
  assert.deepEqual(
    h.alerts.snapshot().map((a) => a.sessionId),
    ['real'],
  );
  h.alerts.read('real');
  assert.equal(h.shown.size, 0);

  h.turn('temp2');
  h.send('session-forked', 'temp2', 'fork');
  h.advance(FINISHED_DELAY_MS);
  assert.equal(h.alerts.snapshot()[0].sessionId, 'fork');
});

test('a session with no name yet is "A session"', () => {
  const h = harness();
  h.turn('untitled');
  h.advance(FINISHED_DELAY_MS);
  assert.equal(h.said()[0].title, 'A session');
});

// --- The notification centre (notification-center.ts) ---

test('each alert is kept once, as it was said', () => {
  const h = harness();
  h.turn('a');
  h.advance(FINISHED_DELAY_MS);
  assert.deepEqual(h.recorded, h.said());
  h.turn('a');
  h.advance(FINISHED_DELAY_MS);
  assert.equal(h.recorded.length, 2, 'the next turn is another one');
});

test('a session whose id changes is not a new alert', () => {
  const h = harness();
  h.turn('a');
  h.advance(FINISHED_DELAY_MS);
  h.send('session-detected', 'a', 'b');
  assert.equal(h.said().length, 2, 'the phones hear it under its new id');
  assert.equal(h.recorded.length, 1);
});

test('an alert nobody has to hear is not kept', () => {
  const h = harness({ looking: new Set(['a']) });
  h.turn('a');
  h.advance(FINISHED_DELAY_MS);
  assert.deepEqual(h.recorded, []);
});

test('a kind of alert turned off is neither said nor kept', () => {
  const h = harness({ off: new Set(['finished']) });
  h.turn('a');
  h.advance(FINISHED_DELAY_MS);
  assert.deepEqual([h.said(), h.recorded, h.shown.size], [[], [], 0]);
  h.send('terminal-notification', 'a', 'Allow Bash?', 'attention');
  h.advance(ATTENTION_DELAY_MS);
  assert.equal(h.recorded.length, 1, 'the other kind still comes');
});

test('a session opened is seen: its alert goes and its notifications are read', () => {
  const h = harness();
  h.turn('a');
  h.advance(FINISHED_DELAY_MS);
  h.alerts.opened('a');
  assert.deepEqual(h.seen, ['a']);
  assert.equal(h.shown.size, 0);
});

test('a session that goes back to work was not seen', () => {
  const h = harness();
  h.turn('a');
  h.advance(FINISHED_DELAY_MS);
  h.alerts.noticesChanged({ ready: ['a'] });
  h.send('cli-busy-state', 'a', true);
  h.alerts.noticesChanged({});
  assert.equal(h.shown.size, 0, 'the alert is over');
  assert.deepEqual(h.seen, []);
});

test('nor was one that ended, whose marks go with it', () => {
  const h = harness();
  h.turn('a');
  h.advance(FINISHED_DELAY_MS);
  h.alerts.noticesChanged({ ready: ['a'] });
  h.send('process-exited', 'a', 0);
  h.alerts.noticesChanged({});
  assert.deepEqual(h.seen, []);
});

test('a mark the user takes away reads the notifications too', () => {
  const h = harness();
  h.turn('a');
  h.advance(FINISHED_DELAY_MS);
  h.alerts.noticesChanged({ ready: ['a'] });
  h.alerts.noticesChanged({});
  assert.deepEqual(h.seen, ['a']);
  h.alerts.noticesChanged({ ready: ['never-heard-of'] });
  h.alerts.noticesChanged({});
  assert.deepEqual(h.seen, ['a', 'never-heard-of'], 'also one kept from before the app started');
});

test('what is in front reads its notifications, also those whose alert is long over', () => {
  const h = harness({ looking: new Set(['a']), unread: new Set(['a', 'b']) });
  h.alerts.refresh();
  assert.deepEqual(h.seen, ['a']);
});

const QUIET = { body: 'Still running after 30m: npm test', plain: 'A command is still running after 30m' };

test('a session at work that is quiet is told of, and that goes when it moves again', () => {
  const h = harness({ off: new Set(['attention']) });
  h.send('cli-busy-state', 'a', true);
  h.alerts.quiet('a', QUIET);
  assert.deepEqual(h.said(), [{ sessionId: 'a', kind: 'attention', body: QUIET.body, quiet: QUIET.plain, title: 'Session a', at: 0 }]);
  h.alerts.stirred('a');
  assert.deepEqual(h.events.at(-1), ['session-alert-cleared', 'a']);
  h.alerts.stirred('a');
  h.alerts.stirred('nobody');
  assert.equal(h.events.length, 2);
});

const BACK = { body: 'Back from Later: after the release', plain: 'Back from Later' };

test('a session that is back from Later is told of, over a turn that ended meanwhile and not over a question', () => {
  const h = harness({ off: new Set(['attention']) });
  h.alerts.returned('closed', BACK);
  assert.deepEqual(h.said(), [{ sessionId: 'closed', kind: 'attention', body: BACK.body, quiet: BACK.plain, title: 'Session closed', at: 0 }]);
  h.send('cli-busy-state', 'a', true);
  h.send('cli-busy-state', 'a', false);
  h.advance(FINISHED_DELAY_MS);
  h.alerts.returned('a', BACK);
  assert.deepEqual(
    h.said().map((alert) => alert.kind),
    ['attention', 'finished', 'attention'],
  );
  const asking = harness();
  asking.send('terminal-notification', 'a', 'Allow Bash?', 'attention');
  asking.advance(ATTENTION_DELAY_MS);
  asking.alerts.returned('a', BACK);
  assert.equal(asking.shown.get('a').body, 'Allow Bash?');
});

test('a turn that ends while it was quiet is still told of', () => {
  const h = harness();
  h.send('cli-busy-state', 'a', true);
  h.alerts.quiet('a', QUIET);
  h.send('cli-busy-state', 'a', false);
  h.alerts.stirred('a'); // the same event, heard by the watch right after
  assert.equal(h.shown.size, 0);
  h.advance(FINISHED_DELAY_MS);
  assert.deepEqual(
    h.said().map((alert) => alert.kind),
    ['attention', 'finished'],
  );
});

test('that a session is quiet hides neither its question nor the end of its turn', () => {
  const h = harness();
  h.send('cli-busy-state', 'a', true);
  h.alerts.quiet('a', QUIET);
  h.send('terminal-notification', 'a', 'Allow Bash?', 'attention');
  h.advance(ATTENTION_DELAY_MS);
  assert.deepEqual(
    h.said().map((alert) => alert.body),
    [QUIET.body, 'Allow Bash?'],
  );
  // A question that stands says more.
  h.alerts.quiet('a', QUIET);
  h.alerts.stirred('a');
  assert.equal(h.shown.get('a').body, 'Allow Bash?');
  h.send('cli-busy-state', 'b', true);
  h.alerts.quiet('b', QUIET);
  h.send('terminal-notification', 'b', '', 'answered');
  assert.equal(h.shown.get('b').body, QUIET.body, 'an answer is to a question');
  h.send('cli-busy-state', 'b', false);
  h.advance(FINISHED_DELAY_MS);
  assert.equal(h.said().at(-1).kind, 'finished');
});

test('the question of an app outside Axiboard is told of, and taken back with its answer', () => {
  const h = harness();
  h.send('client-question', 'client:c1', 'Waits for your answer: Start a Claude session');
  h.advance(ATTENTION_DELAY_MS);
  assert.deepEqual([h.shown.get('client:c1').kind, h.shown.get('client:c1').body], ['attention', 'Waits for your answer: Start a Claude session']);
  h.send('client-question-over', 'client:c1');
  assert.equal(h.shown.has('client:c1'), false);
});

test('what the voice asks goes to the phones alone: its window shows it on the computer, and nothing said to it is kept', () => {
  const h = harness();
  h.send('client-question', 'user:voice', 'Waits for your answer: Start a Claude session');
  h.advance(ATTENTION_DELAY_MS);
  const said = h.said().map(({ sessionId, body }) => [sessionId, body]);
  h.send('client-question-over', 'user:voice');
  assert.deepEqual([said, h.shown.size, h.recorded, h.events.at(-1)], [[['user:voice', 'Waits for your answer: Start a Claude session']], 0, [], ['session-alert-cleared', 'user:voice']]);
});

// --- A session whose turn is over and that waits for others (session-awaiting.ts) ---

const AWAITS = { since: 1, until: 2, for: [] };

test('a turn that ends while the session awaits something is not said, and is said once when it awaits nothing', () => {
  const h = harness();
  h.send('cli-busy-state', 'a', true);
  h.send('session-awaiting', 'a', AWAITS, null);
  h.send('cli-busy-state', 'a', false);
  h.send('terminal-notification', 'a', 'Claude is waiting for your input', 'idle');
  h.advance(60_000);
  assert.deepEqual(h.said(), []);
  h.send('session-awaiting', 'a', null, null);
  h.send('session-awaiting', 'a', null, null);
  h.advance(FINISHED_DELAY_MS);
  assert.deepEqual(
    h.said().map(({ sessionId, kind }) => [sessionId, kind]),
    [['a', 'finished']],
  );
});

test('the answer to what the user wrote meanwhile is said when it ends, once, and the end of the wait is another end', () => {
  const h = harness();
  const ANSWERS = { ...AWAITS, answering: true };
  h.send('cli-busy-state', 'a', true);
  h.send('session-awaiting', 'a', AWAITS, null);
  h.send('cli-busy-state', 'a', false);
  h.send('session-awaiting', 'a', ANSWERS, null);
  h.send('cli-busy-state', 'a', true);
  h.send('cli-busy-state', 'a', false);
  h.advance(FINISHED_DELAY_MS);
  assert.equal(h.said().length, 1);
  h.send('terminal-notification', 'a', 'Claude is waiting for your input', 'idle');
  h.advance(60_000);
  assert.equal(h.said().length, 1);
  h.send('session-awaiting', 'a', null, null);
  h.advance(FINISHED_DELAY_MS);
  assert.equal(h.said().length, 2);
});

test('a session that goes on by itself is finished only at the end of its last turn', () => {
  const h = harness();
  h.send('cli-busy-state', 'a', true);
  h.send('session-awaiting', 'a', AWAITS, null);
  h.send('cli-busy-state', 'a', false);
  h.send('cli-busy-state', 'a', true);
  h.send('session-awaiting', 'a', null, null);
  h.advance(60_000);
  assert.deepEqual(h.said(), []);
  h.send('cli-busy-state', 'a', false);
  h.advance(FINISHED_DELAY_MS);
  assert.equal(h.said().length, 1);
});

test('what a session that awaits asks the user is said at once, and its end says no more than that', () => {
  const h = harness();
  h.send('session-awaiting', 'a', AWAITS, null);
  h.send('terminal-notification', 'a', 'Claude needs your permission: Bash', 'attention');
  h.advance(ATTENTION_DELAY_MS);
  assert.deepEqual(
    h.said().map(({ kind }) => kind),
    ['attention'],
  );
  h.send('process-exited', 'a', 0);
  h.send('session-awaiting', 'a', null, null);
  h.advance(60_000);
  assert.deepEqual(
    h.said().filter(({ kind }) => kind === 'finished'),
    [],
  );
});
