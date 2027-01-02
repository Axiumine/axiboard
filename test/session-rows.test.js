// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session's title, live state, marks and words, as the phone app and Axiboard Server show them (shared/src/session-rows.ts).
const { describe, it, test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { applyLiveEvent, canFork, cleanDisplayName, cliLabel, elapsedLabel, liveFromStates, noticesFrom, relativeTime, rowState, runtimeLabel, sessionState, sessionSubtitle, sessionTitle, shortProjectPath, shownState, stateAfterTurn } = require(srcPaths.file('shared/src/session-rows'));

const now = Date.parse('2026-11-01T15:00:00Z');
const at = (minutesAgo) => new Date(now - minutesAgo * 60000).toISOString();

test('titles follow name, then AI title, then summary, cleaned like the desktop', () => {
  assert.equal(sessionTitle({ sessionId: 'x', projectPath: '/', name: 'Mine', aiTitle: 'AI', summary: 'S' }), 'Mine');
  assert.equal(sessionTitle({ sessionId: 'x', projectPath: '/', aiTitle: 'AI', summary: 'S' }), 'AI');
  assert.equal(sessionTitle({ sessionId: 'x', projectPath: '/' }), 'New session');
  assert.equal(sessionTitle({ sessionId: 'x', projectPath: '/', type: 'terminal' }), 'Terminal');
  assert.equal(cleanDisplayName('Implement the following plan:  <command>Fix</command>   it'), 'Fix it');
  assert.equal(shortProjectPath('/Users/alex/Code/axiboard'), 'Code/axiboard');
});

test('relative times read like the desktop', () => {
  assert.equal(relativeTime(at(0), now), 'just now');
  assert.equal(relativeTime(at(5), now), '5m ago');
  assert.equal(relativeTime(at(180), now), '3h ago');
  assert.equal(relativeTime(at(60 * 24 * 2), now), '2d ago');
  assert.equal(relativeTime(null, now), '');
});

test('events move a session between working, waiting and stopped', () => {
  let live = {};
  live = applyLiveEvent(live, 'cli-busy-state', ['s1', true]);
  assert.equal(sessionState(live.s1), 'busy');
  live = applyLiveEvent(live, 'terminal-notification', ['s1', 'Claude needs your permission', 'attention']);
  assert.equal(sessionState(live.s1), 'attention');
  live = applyLiveEvent(live, 'cli-busy-state', ['s1', true]);
  assert.equal(sessionState(live.s1), 'busy');
  live = applyLiveEvent(live, 'cli-busy-state', ['s1', false]);
  assert.equal(sessionState(live.s1), 'running');
  live = applyLiveEvent(live, 'terminal-notification', ['s1', 'Red or blue?', 'attention']);
  live = applyLiveEvent(live, 'terminal-notification', ['s1', '', 'answered']);
  assert.equal(sessionState(live.s1), 'running');
  assert.equal(applyLiveEvent(live, 'terminal-notification', ['unknown', '', 'answered']), live);
  const same = applyLiveEvent(live, 'terminal-notification', ['s1', 'done', 'idle']);
  assert.equal(same, live);
  live = applyLiveEvent(live, 'session-forked', ['s1', 's2']);
  assert.equal(live.s1, undefined);
  assert.equal(sessionState(live.s2), 'running');
  live = applyLiveEvent(live, 'process-exited', ['s2', 0, 0, false]);
  assert.equal(sessionState(live.s2), 'idle');
});

test("the desktop's marks arrive as sets, whatever shape they come in", () => {
  const notices = noticesFrom({ ready: ['a', 'b'], attention: ['c'] });
  assert.deepEqual([...notices.ready], ['a', 'b']);
  assert.equal(notices.attention.has('c'), true);
  assert.equal(noticesFrom(null).ready.size, 0);
  assert.deepEqual(noticesFrom({ ready: 'a', attention: [1, 'd'] }), { ready: new Set(), attention: new Set(['d']) });
});

test('a row shows needs-you, then working, then a subagent working, then unread, then running', () => {
  const idle = { busy: false, attention: false, exited: false, starting: false };
  const notices = noticesFrom({ ready: ['done', 'busy', 'asked'], attention: ['asked-on-desktop'] });
  assert.equal(rowState('done', undefined, notices), 'unread');
  assert.equal(rowState('done', idle, notices), 'unread');
  assert.equal(rowState('busy', { ...idle, busy: true }, notices), 'busy');
  assert.equal(rowState('asked', { ...idle, attention: true }, notices), 'attention');
  // Needs-you outlives the process on the desktop until someone opens the session.
  assert.equal(rowState('asked-on-desktop', undefined, notices), 'attention');
  assert.equal(rowState('other', idle, notices), 'running');
  assert.equal(rowState('other', undefined, notices), 'idle');
  // A subagent at work: after working and needs-you, before unread, whatever it was doing.
  const sub = { ...idle, subagents: true };
  assert.equal(rowState('other', sub, notices), 'subagent');
  assert.equal(rowState('done', sub, notices), 'subagent');
  assert.equal(rowState('busy', { ...sub, busy: true }, notices), 'busy');
  assert.equal(rowState('asked', { ...sub, attention: true }, notices), 'attention');
  assert.equal(rowState('asked-on-desktop', sub, notices), 'attention');
  // A process that exited has no subagents, whatever the flag says.
  assert.equal(rowState('other', { ...sub, exited: true }, notices), 'idle');
});

test('subagent events set and clear the flag, and leave the rest of the state alone', () => {
  let live = {};
  // Unknown session told to stop: nothing to remember.
  assert.equal(applyLiveEvent(live, 'cli-subagent-state', ['s1', false]), live);
  live = applyLiveEvent(live, 'cli-subagent-state', ['s1', true]);
  assert.equal(live.s1.subagents, true);
  assert.equal(sessionState(live.s1), 'subagent');
  // Said twice: the same map, so nothing redraws.
  assert.equal(applyLiveEvent(live, 'cli-subagent-state', ['s1', true]), live);
  // The main agent starting and stopping again does not touch the flag.
  live = applyLiveEvent(live, 'cli-busy-state', ['s1', true]);
  assert.equal(sessionState(live.s1), 'busy');
  live = applyLiveEvent(live, 'cli-busy-state', ['s1', false]);
  assert.equal(sessionState(live.s1), 'subagent');
  // The session is re-keyed with its flag.
  live = applyLiveEvent(live, 'session-detected', ['s1', 's2']);
  assert.equal(live.s1, undefined);
  assert.equal(live.s2.subagents, true);
  live = applyLiveEvent(live, 'cli-subagent-state', ['s2', false]);
  assert.equal(sessionState(live.s2), 'running');
  live = applyLiveEvent(live, 'cli-subagent-state', ['s2', true]);
  live = applyLiveEvent(live, 'process-exited', ['s2', 0, 0, false]);
  assert.equal(live.s2.subagents, false);
  assert.equal(sessionState(live.s2), 'idle');
  // A malformed event changes nothing.
  assert.equal(applyLiveEvent(live, 'cli-subagent-state', [42, true]), live);
});

test('the snapshot carries subagents, and an older desktop that sends none reads as false', () => {
  const live = liveFromStates([
    { sessionId: 's1', busy: false, attention: false, exited: false, starting: false, subagents: true },
    { sessionId: 's2', busy: false, attention: false, exited: false, starting: false },
  ]);
  assert.equal(live.s1.subagents, true);
  assert.equal(sessionState(live.s1), 'subagent');
  assert.equal(live.s2.subagents, false);
  assert.equal(sessionState(live.s2), 'running');
});

test('the subtitle says a subagent is working', () => {
  assert.equal(sessionSubtitle({ type: 'claude', projectPath: '/w/app' }, { state: 'subagent' }), 'Claude · app · a subagent is working');
});

test('a live session remembers since when it works, while it works', () => {
  let live = {};
  live = applyLiveEvent(live, 'cli-busy-state', ['s1', true], 1_000);
  assert.equal(live.s1.busySince, 1_000);
  // Still working, or waiting for an answer in the middle: the same start.
  live = applyLiveEvent(live, 'terminal-notification', ['s1', 'Claude needs your permission', 'attention'], 4_000);
  live = applyLiveEvent(live, 'cli-busy-state', ['s1', true], 5_000);
  assert.equal(live.s1.busySince, 1_000);
  live = applyLiveEvent(live, 'cli-busy-state', ['s1', false], 9_000);
  assert.equal(live.s1.busySince, undefined);
  live = applyLiveEvent(live, 'cli-busy-state', ['s1', true], 12_000);
  assert.equal(live.s1.busySince, 12_000);
  live = applyLiveEvent(live, 'process-exited', ['s1', 0], 13_000);
  assert.equal(live.s1.busySince, undefined);
});

test('a fresh read of the states keeps the start of work it already knew, and does not invent one', () => {
  const previous = { s1: { busy: true, attention: false, exited: false, starting: false, busySince: 1_000 } };
  const live = liveFromStates(
    [
      { sessionId: 's1', busy: true, attention: false, exited: false, starting: false },
      { sessionId: 's2', busy: true, attention: false, exited: false, starting: false },
      { sessionId: 's3', busy: false, attention: true, exited: false, starting: false },
    ],
    previous,
  );
  assert.equal(live.s1.busySince, 1_000);
  assert.equal(live.s2.busySince, undefined);
  assert.equal(sessionState(live.s3), 'attention');
});

test('how long a session works, short', () => {
  assert.equal(elapsedLabel(0), '0s');
  assert.equal(elapsedLabel(44_400), '44s');
  assert.equal(elapsedLabel(185_000), '3m 5s');
  assert.equal(elapsedLabel(3_900_000), '1h 5m');
  assert.equal(elapsedLabel(-5), '0s');
});

test("a session's subtitle: the CLI, its track, its folder and what it does", () => {
  const session = { sessionId: 's1', projectPath: '/Users/me/code/harbor-app', runtime: 'claude' };
  assert.equal(sessionSubtitle(session, { track: 'Build', state: 'busy', working: '44s' }), 'Claude · Build · harbor-app · working 44s');
  assert.equal(sessionSubtitle(session, { state: 'busy' }), 'Claude · harbor-app · working');
  assert.equal(sessionSubtitle({ ...session, runtime: 'codex' }, { state: 'attention' }), 'Codex · harbor-app · waiting for you');
  assert.equal(sessionSubtitle(session, { state: 'idle' }), 'Claude · harbor-app · not running');
  assert.equal(sessionSubtitle(session, { state: 'running' }), 'Claude · harbor-app');
});

test('every CLI the desktop runs has its name, OpenCode included', () => {
  assert.equal(cliLabel({ runtime: 'claude' }), 'Claude');
  assert.equal(cliLabel({ runtime: 'codex' }), 'Codex');
  assert.equal(cliLabel({ runtime: 'opencode' }), 'OpenCode');
  assert.equal(cliLabel({}), 'Claude');
  assert.equal(cliLabel({ type: 'terminal', runtime: 'opencode' }), 'Terminal');
});

test('an OpenCode session cannot be forked yet, and neither can a terminal', () => {
  assert.equal(canFork({ runtime: 'claude' }), true);
  assert.equal(canFork({ runtime: 'codex' }), true);
  assert.equal(canFork({}), true);
  assert.equal(canFork({ runtime: 'opencode' }), false);
  assert.equal(canFork({ type: 'terminal' }), false);
});

describe('the context of a session', () => {
  const usage = { tokens: 142_000, window: 258_000 };
  const states = (over = {}) => liveFromStates([{ sessionId: 's1', context: usage, ...over }]);

  it('comes with the live states, and not from an older computer', () => {
    assert.deepEqual(states().s1.context, usage);
    assert.equal(Object.hasOwn(liveFromStates([{ sessionId: 's1' }]).s1, 'context'), false);
    assert.equal(states({ context: { tokens: 'many' } }).s1.context, undefined);
  });

  it('is not shown for a session that ended', () => {
    assert.equal(states({ exited: true }).s1.context, undefined);
    assert.equal(applyLiveEvent(states(), 'process-exited', ['s1']).s1.context, undefined);
  });

  it('follows the session-context event, also without a window', () => {
    const next = applyLiveEvent(states(), 'session-context', ['s1', { tokens: 950, window: null }]);
    assert.deepEqual(next.s1.context, { tokens: 950, window: null });
    assert.deepEqual(applyLiveEvent({}, 'session-context', ['s1', usage]).s1.context, usage);
  });

  it('is taken back by the computer, when switched off', () => {
    assert.equal(applyLiveEvent(states(), 'session-context', ['s1', null]).s1.context, undefined);
  });

  it('redraws nothing when the row already reads so', () => {
    const live = states();
    assert.equal(applyLiveEvent(live, 'session-context', ['s1', { ...usage }]), live);
    const none = {};
    assert.equal(applyLiveEvent(none, 'session-context', ['s1', null]), none);
  });

  it('moves to the new id of a fork or a detected session', () => {
    assert.deepEqual(applyLiveEvent(states(), 'session-forked', ['s1', 's2']).s2.context, usage);
    assert.deepEqual(applyLiveEvent(states(), 'session-detected', ['s1', 's2']).s2.context, usage);
  });
});

test('a CLI that is not listed is named after its id', () => {
  assert.equal(runtimeLabel('gemini'), 'Gemini');
  assert.equal(runtimeLabel(null), 'Claude');
  assert.equal(canFork({ runtime: 'gemini' }), true);
});

test('a time a week old or more is a date, with its year when it is another one', () => {
  const date = (iso, options) => new Date(iso).toLocaleDateString(undefined, options);
  const recent = at(60 * 24 * 10);
  assert.equal(relativeTime(recent, now), date(recent, { month: 'short', day: 'numeric' }));
  assert.equal(relativeTime('2025-01-05T10:00:00Z', now), date('2025-01-05T10:00:00Z', { year: 'numeric', month: 'short', day: 'numeric' }));
});

test('rows of the states that are no session are left out', () => {
  assert.deepEqual(Object.keys(liveFromStates([null, 'x', {}, { sessionId: 1 }, { sessionId: 's1' }])), ['s1']);
});

test('a session that went quiet says since when, until it is heard again or ends', () => {
  const quiet = { workingSince: 1, since: 2 };
  const read = liveFromStates([
    { sessionId: 's1', quiet },
    { sessionId: 's2', quiet, exited: true },
    { sessionId: 's3', quiet: { since: 'x' } },
  ]);
  assert.deepEqual(read.s1.quiet, quiet);
  assert.equal(read.s2.quiet, undefined);
  assert.equal(read.s3.quiet, undefined);
  let live = applyLiveEvent({}, 'session-quiet', ['s1', quiet]);
  assert.deepEqual(live, {});
  live = applyLiveEvent(liveFromStates([{ sessionId: 's1' }]), 'session-quiet', ['s1', quiet]);
  assert.deepEqual(live.s1.quiet, quiet);
  assert.equal(Object.hasOwn(applyLiveEvent(live, 'session-quiet', ['s1', null]).s1, 'quiet'), false);
});

const awaiting = { since: 1, until: 9, for: [{ kind: 'session', sessionId: 's9', title: 'Fix the cart' }] };
const background = { count: 2, since: 3 };
const quietNotices = { ready: new Set(), attention: new Set() };

test('a session says what it awaits and what it runs in the background, until the computer takes them back or it ends', () => {
  const read = liveFromStates([
    { sessionId: 's1', awaiting, background: { ...background, titles: ['npm run dev'] } },
    { sessionId: 's2', awaiting: { since: 1, for: [] }, background: { count: 'x' } },
    { sessionId: 's3', awaiting: { ...awaiting, for: ['x', { kind: 'later' }] } },
  ]);
  assert.deepEqual([read.s1.awaiting, read.s1.background], [awaiting, background]);
  assert.deepEqual([read.s2.awaiting, read.s2.background], [undefined, undefined]);
  assert.deepEqual(read.s3.awaiting.for, [{ kind: 'later' }], 'a kind of thing not known here is kept');
  assert.deepEqual(applyLiveEvent({}, 'session-awaiting', ['s1', awaiting, null]), {});
  let live = applyLiveEvent(liveFromStates([{ sessionId: 's1' }]), 'session-awaiting', ['s1', awaiting, background]);
  assert.deepEqual([live.s1.awaiting, live.s1.background], [awaiting, background]);
  const ended = applyLiveEvent(live, 'process-exited', ['s1']);
  assert.deepEqual([ended.s1.awaiting, ended.s1.background], [undefined, undefined]);
  live = applyLiveEvent(live, 'session-awaiting', ['s1', null, null]);
  assert.equal(Object.hasOwn(live.s1, 'awaiting') || Object.hasOwn(live.s1, 'background'), false);
});

test('a session awaits only when it neither works, asks nor is over, and comes before unread', () => {
  const state = (row, notices = quietNotices) => shownState('s1', liveFromStates([{ sessionId: 's1', awaiting, ...row }]).s1, notices);
  assert.equal(state({}), 'awaiting');
  assert.equal(state({}, { ...quietNotices, ready: new Set(['s1']) }), 'awaiting');
  assert.equal(state({}, { ...quietNotices, attention: new Set(['s1']) }), 'attention');
  assert.equal(state({ attention: true }), 'attention');
  assert.equal(state({ busy: true }), 'busy');
  assert.equal(state({ subagents: 1 }), 'subagent');
  assert.equal(state({ exited: true }), 'idle');
  assert.equal(state({ awaiting: null }), 'running');
  assert.equal(shownState('s1', undefined, quietNotices), 'idle');
});

test('what a turn left shows only while nothing works and nothing is asked', () => {
  const live = { busy: false, attention: false, exited: false, starting: false, background: { count: 1, since: 1 } };
  assert.equal(stateAfterTurn(live, false), live);
  assert.deepEqual([stateAfterTurn(live, true), stateAfterTurn({ ...live, busy: true }, false), stateAfterTurn({ ...live, subagents: true }, false), stateAfterTurn({ ...live, attention: true }, false), stateAfterTurn(undefined, false)], [undefined, undefined, undefined, undefined, undefined]);
});

test('a phone that does not know the state reads the session as before', () => {
  const plain = liveFromStates([{ sessionId: 's1' }]);
  const told = applyLiveEvent(plain, 'session-awaiting', ['s1', awaiting, background]);
  const unread = { ...quietNotices, ready: new Set(['s1']) };
  assert.equal(rowState('s1', told.s1, quietNotices), rowState('s1', plain.s1, quietNotices));
  assert.equal(rowState('s1', told.s1, unread), 'unread');
  assert.equal(sessionState(told.s1), 'running');
});

test('the line under a title says what the session awaits, and only while nothing else goes on', () => {
  const session = { type: 'claude', projectPath: '/w/app' };
  assert.equal(sessionSubtitle(session, { state: 'running', awaiting: 'Awaiting 3 sessions · 12m' }), 'Claude · app · Awaiting 3 sessions · 12m');
  assert.equal(sessionSubtitle(session, { state: 'busy', awaiting: 'Awaiting 3 sessions · 12m' }), 'Claude · app · working');
});

test('a session takes another id only when it is known and the new one is a text', () => {
  const live = liveFromStates([{ sessionId: 's1' }]);
  assert.equal(applyLiveEvent(live, 'session-forked', ['s1', 2]), live);
  assert.equal(applyLiveEvent(live, 'session-detected', ['s9', 's2']), live);
});

test('an event that says nothing of the live states changes nothing', () => {
  const live = liveFromStates([{ sessionId: 's1' }]);
  assert.equal(applyLiveEvent(live, 'projects-changed', ['s1']), live);
  assert.equal(applyLiveEvent(live, 'toString', ['s1']), live);
});

test('a context with no window has none', () => {
  assert.deepEqual(liveFromStates([{ sessionId: 's1', context: { tokens: 5 } }]).s1.context, { tokens: 5, window: null });
  assert.equal(liveFromStates([{ sessionId: 's1', context: 7 }]).s1.context, undefined);
});
