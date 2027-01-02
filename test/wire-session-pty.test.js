// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

// wireSessionPty from main.js (app/wire-session-pty.ts), run against a fake PTY:
// what each CLI's output makes Axiboard announce. It reads its state from
// the context, as main.js's getters do.
const { createWireSessionPty } = require(srcPaths.file('src/main/app/wire-session-pty.ts'));

function wire(harnessId, more = {}) {
  const events = [];
  let onData = null;
  const session = {
    pty: {
      onData: (fn) => {
        onData = fn;
      },
      onExit() {},
    },
    outputBuffer: [],
    outputBufferSize: 0,
    runtime: harnessId,
    ...more,
  };
  const quiet = { debug() {}, info() {}, warn() {}, error() {} };
  const context = {
    ...require(srcPaths.file('cli-state')),
    progressBusyState: require(srcPaths.file('harnesses')).progressBusyState,
    emit: (channel, ...args) => {
      if (channel !== 'terminal-data') events.push([channel, ...args]);
    },
    log: quiet,
    sendTerminalBusy() {},
    getCachedSession: () => null,
    notifyRendererProjectsChanged() {},
    terminalFanout: { feed() {} },
    MAX_BUFFER_SIZE: 1 << 20,
    activeSessions: new Map(),
  };
  Object.assign(context, createWireSessionPty({ data: () => context, exit: () => context, sessions: () => context.activeSessions }));
  context.wireSessionPty('s1', session, require(srcPaths.file('harnesses')).getHarness(harnessId));
  return { feed: (data) => onData(data), events, session };
}

const osc7501 = (fields) => `\x1b]7501;${fields}\x1b\\`;
const b64 = (text) => Buffer.from(text).toString('base64');

// OpenCode's TUI sends a record for each session it has open (its tabs share the folder), and one with no id that
// sums them up: only this session's own records, and the summary's idle, may move its state (design 5c).
test("OpenCode: another session's records do not change this one, its own do", () => {
  const { feed, events, session } = wire('opencode', { opencode: { openCodeId: 'ses_a' } });
  feed(osc7501('state=idle:app=opencode') + '\x1b]0;OpenCode\x07');
  assert.deepEqual(events, []);

  // Another tab works, then waits for a permission: the summary says so, and B's own record.
  feed(osc7501(`state=working:app=opencode:title=${b64('Other')}`) + osc7501(`state=working:id=ses_b:app=opencode:title=${b64('Other')}`));
  feed(osc7501(`state=blocked:kind=permission:app=opencode:msg=${b64('Permission needs input')}`) + osc7501(`state=blocked:id=ses_b:kind=permission:app=opencode:msg=${b64('Permission needs input')}`));
  assert.deepEqual(events.splice(0), [], 'A stays as it was');
  assert.equal(session._needsAttention, undefined);

  // A's own: work, a question, work again, and its end.
  feed(osc7501(`state=working:id=ses_a:app=opencode:title=${b64('New session')}`));
  assert.deepEqual(events.splice(0), [['cli-busy-state', 's1', true]]);
  const title = b64('A title long enough that the message lands well past the first hundred and twenty characters');
  feed(osc7501(`state=blocked:id=ses_a:kind=question:app=opencode:title=${title}:msg=${b64('Input needs response')}`));
  assert.deepEqual(events.splice(0), [
    ['terminal-notification', 's1', 'Input needs response', 'attention'],
    ['cli-busy-state', 's1', false],
  ]);
  assert.equal(session._needsAttention, true);
  feed(osc7501('state=working:id=ses_a:app=opencode'));
  feed(osc7501('state=clear:id=ses_a'));
  assert.deepEqual(events.splice(0), [
    ['terminal-notification', 's1', '', 'answered'],
    ['cli-busy-state', 's1', true],
    ['cli-busy-state', 's1', false],
  ]);
  assert.equal(session._needsAttention, false);

  // B's end says nothing about A; the summary's idle says that nothing works.
  feed(osc7501('state=working:id=ses_a:app=opencode') + osc7501('state=clear:id=ses_b'));
  assert.deepEqual(events.splice(0), [['cli-busy-state', 's1', true]]);
  // A notice has no id, so it may be B's: A's own record stands.
  feed('\x1b]9;Session finished\x07');
  assert.deepEqual(events.splice(0), [['terminal-notification', 's1', 'Session finished', 'idle']]);
  assert.equal(session._cliBusy, true);
  feed(osc7501('state=idle:app=opencode'));
  assert.deepEqual(events.splice(0), [['cli-busy-state', 's1', false]]);
});

test('what a CLI the user added says of itself is not read: no busy state, no title, no notice', () => {
  const said = '\x1b]9;4;3;\x07\x1b]0;Working on it\x07\x1b]9;Needs your input\x07' + osc7501('state=blocked:kind=permission:app=other');
  const mine = wire(null, { isPlainTerminal: true, otherCli: { id: 'mine', name: 'Mine' } });
  mine.feed(said);
  assert.deepEqual(mine.events, []);
  assert.deepEqual([mine.session._cliBusy, mine.session._needsAttention, mine.session._cliTitle], [undefined, undefined, undefined]);
  assert.deepEqual(mine.session.outputBuffer, [said], 'what it writes is still shown');
});

test('OpenCode: a new session is known by the id it was started on, before and after its row is there', () => {
  // Before the app has its own record of it: the id the launch chose.
  const launched = wire('opencode', { pendingLaunch: { tag: 'ses_new' } });
  launched.feed(osc7501('state=working:id=ses_other:app=opencode') + osc7501('state=working:app=opencode'));
  assert.deepEqual(launched.events, []);
  launched.feed(osc7501('state=working:id=ses_new:app=opencode'));
  assert.deepEqual(launched.events.splice(0), [['cli-busy-state', 's1', true]]);
  // Re-keyed onto it: its real id is that one.
  const rekeyed = wire('opencode', { realSessionId: 'ses_new' });
  rekeyed.feed(osc7501('state=working:id=ses_new:app=opencode'));
  assert.deepEqual(rekeyed.events, [['cli-busy-state', 'ses_new', true]]);
});

test('OpenCode: a record that comes before the id is known gives no state, and the records count once it is', () => {
  // A session the app knows only by a temporary id: no record can be its own yet.
  const { feed, events, session } = wire('opencode', { opencode: { openCodeId: null } });
  feed(osc7501('state=working:id=ses_a:app=opencode') + osc7501('state=working:app=opencode'));
  feed(osc7501('state=blocked:kind=permission:app=opencode'));
  assert.deepEqual(events.splice(0), []);
  session.opencode.openCodeId = 'ses_a';
  feed(osc7501('state=working:id=ses_a:app=opencode'));
  assert.deepEqual(events.splice(0), [['cli-busy-state', 's1', true]]);
});

test("OpenCode: an id it writes as a hash is still this session's", () => {
  const long = `ses_${'x'.repeat(40)}`;
  const hashed = `ses_${require('node:crypto').createHash('sha256').update(long).digest('hex').slice(0, 16)}`;
  const { feed, events } = wire('opencode', { opencode: { openCodeId: long } });
  feed(osc7501(`state=working:id=${long.slice(0, 32)}:app=opencode`));
  assert.deepEqual(events.splice(0), []);
  feed(osc7501(`state=working:id=${hashed}:app=opencode`));
  assert.deepEqual(events.splice(0), [['cli-busy-state', 's1', true]]);
});

test("OpenCode: a session's own record does not override the TUI's", () => {
  const { feed, events } = wire('opencode');
  feed(osc7501('state=working:id=ses_other:app=opencode'));
  assert.deepEqual(events, []);
});

test('OpenCode: its "OC | <title>" names the session before it is indexed', () => {
  const { feed, session } = wire('opencode');
  feed('\x1b]0;OC | Fix the login\x07');
  assert.equal(session._cliTitle, 'Fix the login');
});

test('Claude: spinner and idle titles still drive busy as before', () => {
  const { feed, events, session } = wire('claude');
  feed('\x1b]0;⠹ Working\x07');
  feed('\x1b]0;⠼ Working\x07');
  feed('\x1b]0;✳ Done\x07');
  assert.deepEqual(events, [
    ['cli-busy-state', 's1', true],
    ['cli-busy-state', 's1', false],
  ]);
  assert.equal(session._oscIdle, true);
});

test('Claude: progress reports still raise and end a turn', () => {
  const { feed, events } = wire('claude');
  feed('\x1b]9;4;3;\x07');
  feed('\x1b]9;4;0;\x07');
  assert.deepEqual(events, [
    ['cli-busy-state', 's1', true],
    ['cli-busy-state', 's1', false],
  ]);
});

// Claude Code 2.1.348 writes an idle title in the middle of a turn while its progress report still says it runs.
test('Claude: an idle title does not end a turn that the progress report says goes on, and the real end is told', () => {
  const { feed, events, session } = wire('claude');
  feed('\x1b]0;◐ Fix the form\x07\x1b]9;4;3;\x07');
  feed('\x1b]0;✳ Fix the form\x07');
  assert.deepEqual(events.splice(0), [['cli-busy-state', 's1', true]]);
  assert.equal(session._cliBusy, true);
  feed('\x1b]0;◐ Fix the form\x07');
  feed('\x1b]0;✳ Fix the form\x07\x1b]9;4;0;\x07');
  assert.deepEqual(events, [['cli-busy-state', 's1', false]]);
});

test('Codex: an "Action Required" title asks for attention once and ends busy', () => {
  const { feed, events } = wire('codex');
  feed('\x1b]0;⠋ my-project\x07');
  feed('\x1b]0;[ ! ] Action Required my-project\x07');
  feed('\x1b]0;[ ! ] Action Required my-project\x07');
  assert.deepEqual(events, [
    ['cli-busy-state', 's1', true],
    ['terminal-notification', 's1', '[ ! ] Action Required my-project', 'attention'],
    ['cli-busy-state', 's1', false],
  ]);
});

test('OpenCode: a status record split across two chunks still counts, once', () => {
  // OpenCode sends a record only when it changes, so a lost one is not repeated.
  const record = osc7501('state=working:id=ses_a:app=opencode');
  for (const cut of [5, 12, 30, record.length - 1, 3]) {
    const { feed, events } = wire('opencode', { opencode: { openCodeId: 'ses_a' } });
    feed('output ' + record.slice(0, cut));
    feed(record.slice(cut) + ' more output');
    assert.deepEqual(events, [['cli-busy-state', 's1', true]], `cut at ${cut}`);
  }
});

test('OpenCode: a record in one chunk is not read twice with the next one', () => {
  const { feed, events } = wire('opencode', { opencode: { openCodeId: 'ses_a' } });
  feed(osc7501('state=working:id=ses_a:app=opencode'));
  feed(osc7501('state=idle:app=opencode') + osc7501('state=working:id=ses_a:app=opencode').slice(0, 9));
  feed(osc7501('state=working:id=ses_a:app=opencode').slice(9));
  assert.deepEqual(events, [
    ['cli-busy-state', 's1', true],
    ['cli-busy-state', 's1', false],
    ['cli-busy-state', 's1', true],
  ]);
});

// What Claude Code 2.1.352 writes, as recorded. It asks the terminal whether it reads status records; once herdr-core has
// said so, its titles have no mark any more. With a prompt at the launch, one busy title may be out by then.
const START = ['\x1b]0;Claude Code\x07\x1b]9;4;0;\x07', '\x1b]0;✳ Claude Code\x07\x1b]7501;?\x1b\\'];
const LATE_ANSWER = [...START, `${osc7501('state=working:app=claude-code')}\x1b]0;◐ Claude Code\x07\x1b]9;4;3;\x07`, '\x1b]0;Claude Code\x07'];
const TURN_ENDS = `${osc7501('state=done:app=claude-code')}\x1b]9;4;0;\x07`;
const busyEvents = (events) => events.filter(([channel]) => channel === 'cli-busy-state').map(([, , busy]) => busy);

test('Claude: a busy title written before the titles lose their mark does not keep the session working', () => {
  const { feed, events, session } = wire('claude');
  for (const chunk of [...LATE_ANSWER, '\x1b]0;Ready reply\x07', TURN_ENDS]) feed(chunk);
  assert.deepEqual(busyEvents(events), [true, false]);
  feed('\x1b]9;4;3;\x07');
  feed(TURN_ENDS);
  assert.deepEqual(busyEvents(events), [true, false, true, false], 'the next turns too');
  assert.equal(session._cliBusy, false);
});

test('Claude: the end of a turn is read wherever a chunk cuts it', () => {
  for (const end of ['\x1b]0;✳ Fix the form\x07\x1b]9;4;0;\x07', '\x1b]0;✳ Fix the form\x1b\\\x1b]9;4;0;\x1b\\', TURN_ENDS]) {
    for (let cut = 0; cut <= end.length; cut++) {
      const { feed, events } = wire('claude');
      feed(end === TURN_ENDS ? '\x1b]9;4;3;\x07' : '\x1b]0;◐ Fix the form\x07\x1b]9;4;3;\x07');
      feed(`text${end.slice(0, cut)}`);
      feed(`${end.slice(cut)}text`);
      assert.deepEqual(busyEvents(events), [true, false], `${JSON.stringify(end)} cut at ${cut}`);
    }
  }
});

test('Claude: a question is announced once, at once, and ends when it is answered or dropped', () => {
  const ask = osc7501(`state=blocked:app=claude-code:kind=question:msg=${b64('answer: Red or blue?')}`);
  const { feed, events, session } = wire('claude');
  feed('\x1b]9;4;3;\x07');
  feed(ask);
  feed('\x1b]9;4;0;\x07');
  feed('\x1b]9;Claude Code · Colours: Red or blue?\x07');
  assert.deepEqual(events.splice(0), [
    ['cli-busy-state', 's1', true],
    ['terminal-notification', 's1', 'answer: Red or blue?', 'attention'],
    ['cli-busy-state', 's1', false],
    ['terminal-notification', 's1', 'Claude Code · Colours: Red or blue?', null],
  ]);
  assert.equal(session._needsAttention, true);
  feed(osc7501('state=working:app=claude-code'));
  assert.equal(session._needsAttention, false);
  feed('\x1b]9;4;3;\x07');
  feed(ask);
  feed('\x1b]9;4;0;\x07');
  events.splice(0);
  feed(osc7501('state=idle:app=claude-code')); // Escape
  assert.deepEqual(events, [['terminal-notification', 's1', '', 'answered']], 'whoever waits for the session is told');
  assert.equal(session._needsAttention, false);
});

test('Claude: a second question in the piece of output that ends the first is asked still', () => {
  const ask = osc7501(`state=blocked:app=claude-code:kind=permission:msg=${b64('Bash')}`);
  const { feed, events, session } = wire('claude');
  feed('\x1b]9;4;3;\x07' + ask + '\x1b]9;4;0;\x07');
  events.splice(0);
  feed(osc7501('state=working:app=claude-code') + '\x1b]9;4;3;\x07' + ask + '\x1b]9;4;0;\x07');
  assert.deepEqual(events, [
    ['terminal-notification', 's1', '', 'answered'],
    ['cli-busy-state', 's1', true],
    ['terminal-notification', 's1', 'Bash', 'attention'],
    ['cli-busy-state', 's1', false],
  ]);
  assert.deepEqual([session._needsAttention, session._cliBusy], [true, false]);
});

test('Claude: a background command that outlives the turn does not keep the session working', () => {
  const { feed, events } = wire('claude');
  feed(`${osc7501('state=working:app=claude-code')}\x1b]9;4;3;\x07`);
  feed(osc7501(`state=working:app=claude-code:id=b1hhv6a15:title=${b64('Sleep 60 seconds')}`));
  feed(osc7501(`state=working:app=claude-code:msg=${b64('1 shell still running')}`) + '\x1b]9;4;0;\x07');
  const isNote = ([channel]) => channel === 'session-awaiting';
  assert.deepEqual(
    events.filter((event) => !isNote(event)),
    [
      ['cli-busy-state', 's1', true],
      ['cli-busy-state', 's1', false],
    ],
  );
  assert.deepEqual(
    events.filter(isNote).map(([, , awaiting, background]) => [awaiting, background.count]),
    [[null, 1]],
    'a note, which says nothing of the turn',
  );
});

test('Claude: its notice that the turn is over ends the working state, whatever was missed, and the words of the conversation ask nothing', () => {
  for (const notice of ['Claude is waiting for your input', 'Claude Code · Release: The release needs your approval.']) {
    const { feed, events, session } = wire('claude');
    feed('\x1b]0;◐ Release\x07');
    feed(`\x1b]9;${notice}\x07`);
    assert.deepEqual(events, [
      ['cli-busy-state', 's1', true],
      ['terminal-notification', 's1', notice, 'idle'],
      ['cli-busy-state', 's1', false],
    ]);
    assert.ok(!session._needsAttention);
  }
});

test('a plain terminal: a prompt mark cut in two still ends its command', () => {
  const { createTerminalActivity } = require(srcPaths.file('terminal-activity'));
  const { feed, session } = wire('claude', { activity: createTerminalActivity({ minBusyMs: 0 }) });
  feed('\x1b]133;C\x07');
  feed('done\x1b]133');
  feed(';D;0\x07');
  assert.equal(session.activity.state().busy, false);
});

test('what the output says is the same wherever it is cut', () => {
  const ask = osc7501(`state=blocked:app=claude-code:kind=question:msg=${b64('Red or blue?')}`);
  const output = `\x1b]0;\u25D0 Colours\x1b\\\x1b[32mout\x1b[0m\x1b]9;4;3;\x07\x1b]0;Colours\x07${ask}\x1b]9;4;0;\x1b\\text\x1b[?1049h` + `${osc7501('state=working:app=claude-code')}\x1b]9;4;3;\x07\x1b]9;4;0;\x07\x1b]9;Claude Code · Colours: Blue, then.\x1b\\`;
  const whole = wire('claude');
  whole.feed(output);
  assert.equal(whole.events.length, 7);
  for (let at = 1; at < output.length; at++) {
    for (const size of [1, 2, output.length]) {
      const cut = wire('claude');
      cut.feed(output.slice(0, at));
      for (let i = at; i < output.length; i += size) cut.feed(output.slice(i, i + size));
      assert.deepEqual([cut.events, cut.session.altScreen], [whole.events, true], `cut at ${at}, then every ${size}`);
    }
  }
});

test('the mouse modes a program has on are followed, set together or apart, and off again', () => {
  const { feed, session } = wire('claude');
  feed('text\x1b[?25l');
  assert.equal(session.mouse, undefined);
  feed('\x1b[?1000h\x1b[?1002h\x1b[?1003h\x1b[?1006h');
  assert.deepEqual(session.mouse, { tracking: '1003', encoding: '1006' });
  feed('\x1b[?1003;1006l');
  assert.deepEqual(session.mouse, { tracking: '', encoding: '' });
  feed('\x1b[?10');
  feed('00;1016h');
  assert.deepEqual(session.mouse, { tracking: '1000', encoding: '1016' });
});

// --- What the CLI runs in the background, with its turn over (background-tasks.ts) ---

test('a command left in the background is noted and told, and is taken off when it ends; the session stays as it was', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const { feed, events, session } = wire('claude');
  const noted = () => events.splice(0).filter(([channel]) => channel === 'session-awaiting');
  feed(osc7501(`state=working:app=claude-code:id=b1:title=${b64('npm run dev')}`));
  assert.deepEqual(noted(), [['session-awaiting', 's1', null, { count: 1, since: 1000, titles: ['npm run dev'] }]]);
  t.mock.timers.tick(500);
  feed(osc7501('state=working:app=claude-code:id=b1'));
  assert.deepEqual(noted(), [], 'said again, it is the same one');
  feed(osc7501('state=working:app=claude-code:id=b2'));
  assert.deepEqual(noted(), [['session-awaiting', 's1', null, { count: 2, since: 1000, titles: ['npm run dev'] }]]);
  session._awaiting = { since: 1, until: 2, for: [] };
  feed(osc7501('state=clear:id=b1'));
  assert.deepEqual(noted(), [['session-awaiting', 's1', { since: 1, until: 2, for: [] }, { count: 1, since: 1500 }]]);
  feed(osc7501('state=clear:id=b1') + osc7501('state=clear:id=b2'));
  assert.deepEqual(noted(), [['session-awaiting', 's1', { since: 1, until: 2, for: [] }, null]]);
  assert.deepEqual([session._background, session._cliBusy, session._needsAttention], [undefined, undefined, undefined]);
});

test('a name with a token in it is masked and cut, and a program that names task after task does not fill the memory', () => {
  const { feed, session } = wire('claude');
  const named = `curl -H ghp_abcdefghijklmnopqrstuvwxyz0123456789 ${'x'.repeat(200)}`;
  feed(osc7501(`state=working:app=claude-code:id=b0:title=${b64(named)}`));
  const [title] = session._background.titles;
  assert.ok(!title.includes('ghp_abcdefghij'), title);
  assert.ok(title.length <= 80);
  for (let i = 1; i < 80; i += 1) feed(osc7501(`state=working:app=claude-code:id=b${i}`));
  assert.equal(session._background.count, 50);
});
