// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What test/wire-session-pty.test.js leaves out of src/main/app/wire-session-pty.ts: plain notifications, the bell,
// the alternate screen, the replay buffer, a terminal's activity, the CLI's own title and the end of a session.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createWireSessionPty } = require(srcPaths.file('src/main/app/wire-session-pty.ts'));
const { markBusy, markIdle } = require(srcPaths.file('src/main/cli-state.ts'));

const TITLES = { busy: '⠋ working', idle: '✳ done', attention: 'Action Required', none: 'plain' };

function wire({ session: extra = {}, harness = undefined, over = {}, sessions = new Map() } = {}) {
  const events = [];
  const dataEvents = [];
  const logs = [];
  const calls = { busy: [], fed: [], projects: 0, ended: [], closed: [], detached: [], knowledge: [] };
  let onData;
  let onExit;
  const session = {
    pty: {
      onData: (fn) => {
        onData = fn;
      },
      onExit: (fn) => {
        onExit = fn;
      },
    },
    outputBuffer: [],
    outputBufferSize: 0,
    ...extra,
  };
  const context = {
    sendTerminalBusy: (...args) => calls.busy.push(args.slice(1)),
    isOwnStatusReport: (report) => report.own !== false,
    applyStatusReport: (s, report) => report.channels || [],
    log: { debug: (...a) => logs.push(a.join(' ')), info: (...a) => logs.push(a.join(' ')) },
    emit: (channel, ...args) => (channel === 'terminal-data' ? dataEvents : events).push([channel, ...args]),
    getCachedSession: (id) => (over.cached ? { id } : null),
    notifyRendererProjectsChanged: () => {
      calls.projects += 1;
    },
    markBusy,
    markIdle,
    progressBusyState: ({ level, titleBusy }) => ({ 0: 'idle', 1: 'busy', 3: titleBusy ? null : 'busy' })[level] ?? null,
    MAX_BUFFER_SIZE: over.max ?? 50,
    terminalFanout: { feed: (s, data) => calls.fed.push(data) },
    endSessionTools: (s) => calls.ended.push(s),
    closeMcpServer: (server) => calls.closed.push(server),
    detachMcpServer: (server) => calls.detached.push(server),
    appIsQuitting: !!over.quitting,
    activeSessions: sessions,
    knowledge: { sessionEnded: (id) => calls.knowledge.push(id) },
  };
  const wired = createWireSessionPty({ data: () => context, exit: () => context, sessions: () => sessions });
  wired.wireSessionPty('s1', session, harness === undefined ? defaultHarness() : harness);
  return { feed: (data) => onData(data), exit: (info) => onExit(info), events, dataEvents, logs, calls, session, sessions, wired };
}

function defaultHarness(extra = {}) {
  return {
    statusId: (id) => id,
    parseTitleState: (title) => ({ [TITLES.busy]: 'busy', [TITLES.idle]: 'idle', [TITLES.attention]: 'attention' })[title] ?? null,
    classifyNotification: (message) => (message.includes('permission') ? 'attention' : null),
    ...extra,
  };
}
const osc = (code, payload, end = '\x07') => `\x1b]${code};${payload}${end}`;

test('a plain notification is announced with the kind the CLI gives it, and attention is remembered', () => {
  const s = wire();
  s.feed(osc(9, 'needs your permission to run'));
  s.feed(osc(9, 'just a note', '\x1b\\'));
  assert.deepEqual(
    s.events.filter((e) => e[0] === 'terminal-notification'),
    [
      ['terminal-notification', 's1', 'needs your permission to run', 'attention'],
      ['terminal-notification', 's1', 'just a note', null],
    ],
  );
  assert.equal(s.session._needsAttention, true);
  const noHarness = wire({ harness: null });
  noHarness.feed(osc(9, 'anything'));
  assert.deepEqual(noHarness.events.at(-1), ['terminal-notification', 's1', 'anything', null]);
  assert.equal(noHarness.session._needsAttention, undefined);
});

test('a progress report marks the session busy or idle, and the title wins over a process that reports progress', () => {
  const s = wire();
  s.feed(osc(9, '4;1;50'));
  s.feed(osc(9, '4;0;'));
  s.feed(osc(9, '4;2;'));
  assert.deepEqual(s.events, [
    ['cli-busy-state', 's1', true],
    ['cli-busy-state', 's1', false],
  ]);
  const held = wire({ session: { _titleBusy: true } });
  held.feed(osc(9, '4;3;'));
  assert.deepEqual(held.events, [], 'the title says busy already');
  const settled = wire();
  settled.feed(osc(9, '4;1;1') + osc(9, '4;1;1') + osc(9, '4;0;') + osc(9, '4;0;'));
  assert.deepEqual(
    settled.events,
    [
      ['cli-busy-state', 's1', true],
      ['cli-busy-state', 's1', false],
    ],
    'a state already there is not announced again',
  );
});

test('the title of a CLI sets its busy state, and a blocked session raises attention once', () => {
  const s = wire();
  s.feed(osc(0, TITLES.busy));
  s.feed(osc(2, TITLES.idle));
  s.feed(osc(0, TITLES.attention));
  s.feed(osc(0, TITLES.attention));
  assert.deepEqual(s.events, [
    ['cli-busy-state', 's1', true],
    ['cli-busy-state', 's1', false],
    ['terminal-notification', 's1', TITLES.attention, 'attention'],
  ]);
  s.feed(osc(0, TITLES.busy));
  assert.equal(s.session._titleAttention, false, 'a title that says something else clears the latch');
  s.feed(osc(0, TITLES.none));
  assert.equal(s.session._titleBusy, false, 'a title that means nothing no longer says that the CLI works');
  assert.equal(s.session._cliBusy, true, 'nor that it stopped');
  s.feed(osc(4, 'not a title'));
  const settled = wire();
  settled.feed(osc(0, TITLES.idle) + osc(0, TITLES.busy) + osc(0, TITLES.busy) + osc(0, TITLES.idle));
  assert.deepEqual(settled.events, [
    ['cli-busy-state', 's1', true],
    ['cli-busy-state', 's1', false],
  ]);
});

test('a CLI that names its own session is followed until the cache knows the session', () => {
  const harness = defaultHarness({ titleFromTerminal: (title) => (title.startsWith('T:') ? title.slice(2) : null) });
  const s = wire({ harness });
  s.feed(osc(0, 'T:First'));
  s.feed(osc(0, 'T:First'));
  s.feed(osc(0, 'plain'));
  assert.equal(s.session._cliTitle, 'First');
  assert.equal(s.calls.projects, 1, 'announced once, not for the same title again');
  const known = wire({ harness, over: { cached: true }, session: { realSessionId: 'real' } });
  known.feed(osc(2, 'T:Known'));
  assert.equal(known.calls.projects, 0, 'the session is in the cache: its row follows the transcript');
  const noTitles = wire({ harness: defaultHarness({ titleFromTerminal: undefined }) });
  noTitles.feed(osc(0, 'T:x'));
  assert.equal(noTitles.session._cliTitle, undefined);
});

test('in a plain terminal a title and a status record say nothing, a progress report and a notice do', () => {
  const s = wire({ harness: null });
  s.feed(osc(0, TITLES.busy) + osc(7501, 'state=working'));
  assert.deepEqual(s.events, []);
  s.feed(osc(9, '4;1;50') + osc(9, 'needs your permission'));
  assert.deepEqual(s.events, [
    ['cli-busy-state', 's1', true],
    ['terminal-notification', 's1', 'needs your permission', null],
  ]);
});

test('a bell outside an escape sequence is logged, and one inside is not', () => {
  const s = wire();
  s.feed('ding\x07');
  assert.equal(s.logs.filter((l) => l.includes('[BEL]')).length, 1);
  s.feed(osc(9, 'note'));
  assert.equal(s.logs.filter((l) => l.includes('[BEL]')).length, 1);
});

test('the alternate screen is tracked in both directions, by either escape', () => {
  const s = wire();
  s.feed('\x1b[?1049h');
  assert.equal(s.session.altScreen, true);
  s.feed('\x1b[?1049l');
  assert.equal(s.session.altScreen, false);
  s.feed('\x1b[?47h');
  assert.equal(s.session.altScreen, true);
  s.feed('\x1b[?47l');
  assert.equal(s.session.altScreen, false);
  s.feed('\x1b[?25h');
  assert.equal(s.session.altScreen, false, 'another private mode is not the screen');
  s.feed('text\x1b[?10');
  s.feed('49h');
  assert.equal(s.session.altScreen, true, 'a mark cut in two is read whole');
  assert.equal(s.logs.filter((l) => l.includes('[altscreen]')).length, 5);
  s.feed('\x1b[?1049lone program ends, the next begins\x1b[?1049h');
  assert.equal(s.session.altScreen, true, 'the last mark counts');
  s.feed('\x1b[?1049l\x1b]0;a title that is never finished');
  s.feed('\x1b[?1049h');
  s.feed('more');
  assert.equal(s.session.altScreen, true, 'what came before is not read again');
});

test('the replay buffer keeps the newest output within its size, and a window resize leaves it alone', () => {
  const s = wire({ over: { max: 10 } });
  s.feed('aaaa');
  s.feed('bbbb');
  assert.equal(s.session.replayCut, undefined, 'all of it is still there');
  s.feed('cccc');
  assert.equal(s.session.replayCut, true);
  assert.deepEqual(s.session.outputBuffer, ['bbbb', 'cccc']);
  assert.equal(s.session.outputBufferSize, 8);
  s.feed('d'.repeat(30));
  assert.deepEqual(s.session.outputBuffer, ['d'.repeat(30)], 'one chunk is kept even when it is too big');
  s.session._suppressBuffer = true;
  s.feed('ignored');
  assert.equal(s.session.outputBuffer.length, 1);
  assert.equal(s.calls.fed.at(-1), 'ignored', 'but every client still gets it');
  assert.deepEqual(s.dataEvents.at(-1), ['terminal-data', 's1', 'ignored']);
});

test('a screen painted again takes the place of the replay buffer, and is kept even while a resize holds output back', () => {
  const { REPAINT } = require(srcPaths.file('src/main/hc-pty.ts'));
  const s = wire({ session: { isPlainTerminal: true, replayCut: true } });
  s.feed('painted at another size');
  s.session._suppressBuffer = true;
  s.feed(REPAINT);
  s.feed('painted again');
  assert.equal(s.session.replayCut, false, 'the screen painted again is whole');
  assert.deepEqual(s.session.outputBuffer, [REPAINT, 'painted again']);
  assert.equal(s.session.outputBufferSize, REPAINT.length + 'painted again'.length);
  assert.deepEqual(s.dataEvents.slice(1), [
    ['terminal-data', 's1', REPAINT],
    ['terminal-data', 's1', 'painted again'],
  ]);
});

test('a terminal reports its prompt marks through its activity', () => {
  const answers = [true, false, null];
  const s = wire({ session: { activity: { feedData: () => answers.shift() } } });
  s.feed('one');
  s.feed('two');
  s.feed('three');
  assert.deepEqual(s.calls.busy, [
    ['s1', true],
    ['s1', false],
  ]);
});

test('the output of a process that another live session now owns is dropped', () => {
  const other = { realSessionId: 's1', exited: false, outputBuffer: [] };
  const s = wire({ sessions: new Map([['k2', other]]) });
  s.feed('stale');
  assert.deepEqual(s.dataEvents, []);
  other.exited = true;
  s.feed('fine');
  assert.equal(s.dataEvents.length, 1);
  assert.equal(s.wired.isAnothersId('k2', s.session), false);
  assert.equal(s.wired.isAnothersId('k2', other), false, 'a session is not another of itself');
});

test('status records: carried over a chunk, kept to one CLI, and announced as the CLI says', () => {
  const working = {
    state: 'working',
    channels: [
      ['cli-busy-state', true],
      ['terminal-notification', 'Needs input', 'attention'],
    ],
  };
  const reports = {
    R1: working,
    R2: working,
    Rforeign: { own: false, state: 'x' },
    Rnone: null,
  };
  const harness = defaultHarness({ parseStatusReport: (payload) => reports[payload] });
  const s = wire({ harness, session: { opencode: { openCodeId: 'ses_1' } } });
  s.feed('plain text with no escape');
  assert.deepEqual(s.events, []);
  s.feed(`${osc(7501, 'R1')}${osc(7501, 'Rforeign')}${osc(7501, 'Rnone')}\x1b]75`);
  assert.deepEqual(s.events, [
    ['cli-busy-state', 's1', true],
    ['terminal-notification', 's1', 'Needs input', 'attention'],
  ]);
  assert.equal(
    s.logs.some((l) => l.includes('ATTENTION "Needs input"')),
    true,
  );
  s.feed('01;R2\x07');
  assert.equal(s.events.length, 4, 'the carried end is read with the next chunk, though it has no escape of its own');
});

test('status records name the session by its launch tag, else by its own id', () => {
  const seen = [];
  const harness = defaultHarness({
    parseStatusReport: () => ({ state: 'idle' }),
    statusId: (id) => {
      seen.push(id);
      return id;
    },
  });
  wire({ harness, session: { pendingLaunch: { tag: 'tag-1' } } }).feed(osc(7501, 'R1'));
  wire({ harness, session: { pendingLaunch: {} } }).feed(osc(7501, 'R1'));
  assert.deepEqual(seen, ['tag-1', 's1']);
});

test('the end of a session announces it, tears down what it had and forgets it', () => {
  const sessions = new Map();
  const s = wire({ sessions, session: { mcpServer: { port: 1 }, projectId: 'p1', stopRequested: true } });
  sessions.set('s1', s.session);
  s.exit({ exitCode: 0, signal: 15 });
  assert.equal(s.session.exited, true);
  assert.deepEqual(s.events, [['process-exited', 's1', 0, 15, true]]);
  assert.deepEqual([s.calls.ended.length, s.calls.closed.length, s.calls.detached.length], [1, 1, 0]);
  assert.equal(s.session.mcpServer, null);
  assert.equal(sessions.has('s1'), false);
  assert.deepEqual(s.calls.knowledge, ['p1']);
});

test('a session that was lost is detached, not torn down, and one re-keyed before its exit is announced under both ids', () => {
  const sessions = new Map();
  const s = wire({ sessions, session: { mcpServer: { port: 2 }, realSessionId: 'real' } });
  sessions.set('s1', s.session);
  sessions.set('real', s.session);
  s.exit({ exitCode: 1, lost: true });
  assert.deepEqual([s.calls.ended.length, s.calls.closed.length, s.calls.detached.length], [0, 0, 1]);
  assert.deepEqual(s.events, [
    ['process-exited', 'real', 1, undefined, false],
    ['process-exited', 's1', 1, undefined, false],
  ]);
  assert.equal(sessions.size, 0);
});

test("while the app quits nothing is announced or learnt, and an exit of another live session's id is not announced", () => {
  const quitting = wire({ over: { quitting: true }, session: { projectId: 'p1' } });
  quitting.exit({ exitCode: 0 });
  assert.deepEqual(quitting.events, []);
  assert.deepEqual(quitting.calls.knowledge, []);

  const owner = { realSessionId: 's1', exited: false };
  const stale = wire({ sessions: new Map([['k2', owner]]) });
  stale.exit({ exitCode: 0 });
  assert.deepEqual(stale.events, []);
});
