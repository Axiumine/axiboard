// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test, mock, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Claude Code 2.1.352 when its terminal does not answer the query of the status records in time (the built-in engine
// has nothing that answers it, herdr-core answers late on a loaded computer): it marks busy and idle in the title,
// and a question says nothing but an idle title and, six seconds later, a notice with the question's text. Real
// sessions were recorded (test/fixtures/claude-title-mode.json: what the terminal wrote, and what Claude's registry
// of the sessions that run said beside it) and are played back here through wireSessionPty.
const { createWireSessionPty } = require(srcPaths.file('src/main/app/wire-session-pty.ts'));
const { sessionStates } = require(srcPaths.file('session-states'));
const { recordings } = require('./fixtures/claude-title-mode.json');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-title-mode-'));
after(() => fs.rmSync(home, { recursive: true, force: true }));
afterEach(() => mock.timers.reset());

/** A session of its own, in a Claude account of its own; the registry is a file there. */
function replayer(more = {}) {
  const account = fs.mkdtempSync(path.join(home, 'account-'));
  const registry = path.join(account, 'sessions', `${process.pid}.json`);
  fs.mkdirSync(path.dirname(registry));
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
    runtime: 'claude',
    claudeAccount: account,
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
  context.wireSessionPty('s1', session, require(srcPaths.file('harnesses')).getHarness('claude'));
  const write = ({ status, waitingFor }) => fs.writeFileSync(registry, JSON.stringify({ pid: process.pid, sessionId: 's1', status, ...(waitingFor ? { waitingFor } : {}), updatedAt: Date.now() }));
  let clock = 0;
  const done = new WeakMap();
  return {
    events,
    session,
    write,
    registry,
    /** Plays what is left of the recording up to `until` seconds (all of it without), a timer running when its time comes. */
    play(steps, until = Infinity) {
      const from = done.get(steps) ?? 0;
      const next = steps.findIndex(({ t }, index) => index >= from && t > until);
      done.set(steps, next === -1 ? steps.length : next);
      for (const step of steps.slice(from, next === -1 ? undefined : next)) {
        mock.timers.tick(Math.max(0, Math.round((step.t - clock) * 1000)));
        clock = Math.max(clock, step.t);
        if (step.osc) onData(`\x1b]${step.osc[0]};${step.osc[1]}\x1b\\`);
        if (step.reg) write(step.reg);
      }
    },
    until(seconds) {
      mock.timers.tick(Math.round((seconds - clock) * 1000));
      clock = seconds;
    },
    take: () => events.splice(0),
  };
}
const NEEDS = ['terminal-notification', 's1', 'Needs your input', 'attention'];
const NOTICE = 'Claude Code · AskUserQuestion red or blue: Red or blue?';
const ANSWERED = ['terminal-notification', 's1', '', 'answered'];

test.beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));

test('a question asked in title mode is a session that needs you, as its status record would say, until it is answered', () => {
  const r = replayer();
  const steps = recordings['question answered with Enter'];
  r.play(steps, 9.5);
  assert.deepEqual(r.take(), [['cli-busy-state', 's1', true]]);
  // The title says idle, as it does for a finished turn: the registry has said that the question is asked.
  r.play(steps, 10.54);
  assert.deepEqual(r.take(), [NEEDS, ['cli-busy-state', 's1', false]]);
  assert.equal(r.session._needsAttention, true);
  // The notice is the question's text: it is not a finished turn, and not said twice.
  r.play(steps, 16.5);
  assert.deepEqual(r.take(), [['terminal-notification', 's1', NOTICE, null]]);
  assert.equal(r.session._needsAttention, true);
  // Waiting is looked at, and goes on until it is answered: nothing more is told.
  r.until(18.4);
  assert.deepEqual(r.take(), []);
  // The answer: the work goes on.
  r.play(steps, 18.52);
  assert.deepEqual(r.take(), [ANSWERED, ['cli-busy-state', 's1', true]]);
  assert.equal(r.session._needsAttention, false);
  // And the end of the turn is a finished turn.
  r.play(steps);
  assert.deepEqual(r.take(), [['cli-busy-state', 's1', false]]);
  assert.equal(r.session._needsAttention, false);
  r.until(30);
  assert.deepEqual(r.take(), []);
});

test('a question dropped with Escape, which the terminal does not say, is over', () => {
  const r = replayer();
  const steps = recordings['question dropped with Escape'];
  r.play(steps, 16.51);
  assert.deepEqual(
    r.take().filter(([, , , kind]) => kind === 'attention'),
    [NEEDS],
  );
  assert.equal(r.session._needsAttention, true);
  r.play(steps);
  assert.deepEqual(r.take(), []);
  r.until(19.7);
  assert.deepEqual(r.take(), [ANSWERED]);
  assert.equal(r.session._needsAttention, false);
  assert.equal(r.session._cliBusy, false);
  r.until(60);
  assert.deepEqual(r.take(), []);
});

test('the approval of a plan needs you as soon as the title says idle, and ends when it is dropped with Escape', () => {
  const r = replayer();
  const steps = recordings['plan dropped with Escape'];
  r.play(steps, 14.01);
  // The registry (which says "permission prompt", for a plan as for a permission) was written just after the title.
  assert.deepEqual(r.take(), [
    ['cli-busy-state', 's1', true],
    ['cli-busy-state', 's1', false],
  ]);
  r.until(14.3);
  // Long before the notice, and before a squad line is typed into the dialog (squad-delivery.ts, IDLE_DELAY_MS).
  assert.deepEqual(r.take(), [NEEDS]);
  assert.equal(r.session._needsAttention, true);
  assert.equal(sessionStates([['s1', r.session]])[0].attention, true);
  // The notice, six seconds later, says what for: it is not raised again.
  r.play(steps, 20.01);
  assert.deepEqual(r.take(), [['terminal-notification', 's1', 'Claude Code · Plan for hello.txt file: Claude Code needs your approval for the plan', null]]);
  assert.equal(r.session._needsAttention, true);
  r.until(22);
  assert.deepEqual(r.take(), []);
  r.play(steps);
  r.until(23.5);
  assert.deepEqual(r.take(), [ANSWERED]);
  assert.equal(r.session._needsAttention, false);
});

test('a registry that says it later than the look that follows the title leaves the approval of a plan to its notice, and Escape still ends it', () => {
  const r = replayer();
  const steps = recordings['plan dropped with Escape'].map((step) => (step.reg?.waitingFor ? { ...step, t: 17 } : step)).sort((one, two) => one.t - two.t);
  r.play(steps, 16.9);
  assert.deepEqual(r.take(), [
    ['cli-busy-state', 's1', true],
    ['cli-busy-state', 's1', false],
  ]);
  assert.ok(!r.session._needsAttention);
  r.play(steps, 20.01);
  assert.deepEqual(r.take(), [['terminal-notification', 's1', 'Claude Code · Plan for hello.txt file: Claude Code needs your approval for the plan', 'attention']]);
  assert.equal(r.session._needsAttention, true);
  r.play(steps);
  r.until(23.5);
  assert.deepEqual(r.take(), [ANSWERED]);
  assert.equal(r.session._needsAttention, false);
  r.until(60);
  assert.deepEqual(r.take(), []);
});

test('what is asked of the user is raised whatever it is, and a dialog that the user opened is not', () => {
  const turn = [
    { t: 1, osc: ['0', '◐ Work'] },
    { t: 1, osc: ['9', '4;3;'] },
    { t: 3, osc: ['0', '✳ Work'] },
    { t: 3, osc: ['9', '4;0;'] },
  ];
  for (const waitingFor of ['permission prompt', 'sandbox request', 'worker request']) {
    const r = replayer();
    r.write({ status: 'waiting', waitingFor });
    r.play(turn);
    assert.deepEqual(r.take(), [['cli-busy-state', 's1', true], NEEDS, ['cli-busy-state', 's1', false]], waitingFor);
    assert.equal(r.session._needsAttention, true, waitingFor);
  }
  const dialog = replayer();
  dialog.write({ status: 'waiting', waitingFor: 'dialog open' });
  dialog.play(turn);
  assert.deepEqual(dialog.take(), [
    ['cli-busy-state', 's1', true],
    ['cli-busy-state', 's1', false],
  ]);
  dialog.until(10);
  assert.deepEqual(dialog.take(), []);
  assert.ok(!dialog.session._needsAttention);
});

test('a look at the registry that fails, while a question waits, is not the end of the watch', () => {
  const r = replayer();
  const steps = recordings['question dropped with Escape'];
  r.play(steps, 10.6);
  assert.deepEqual(r.take(), [['cli-busy-state', 's1', true], NEEDS, ['cli-busy-state', 's1', false]]);
  // A file that is written over at that moment is half there, or not there.
  fs.writeFileSync(r.registry, '{"pid": 4242, "sessionId": "s1", "sta');
  r.until(11.7);
  assert.deepEqual(r.take(), []);
  fs.rmSync(r.registry);
  r.until(12.8);
  assert.deepEqual(r.take(), []);
  assert.equal(r.session._needsAttention, true);
  // The question is dropped meanwhile: the next look that reads the file says so.
  r.write({ status: 'idle' });
  r.until(14);
  assert.deepEqual(r.take(), [ANSWERED]);
  assert.equal(r.session._needsAttention, false);
  r.until(60);
  assert.deepEqual(r.take(), []);
});

test('a finished turn stays a finished turn, whether the registry is before the title or a few milliseconds after it', () => {
  const finished = replayer();
  finished.play(recordings['finished turn: a command that needs no permission']);
  assert.deepEqual(finished.take(), [
    ['cli-busy-state', 's1', true],
    ['cli-busy-state', 's1', false],
    ['terminal-notification', 's1', 'Claude Code · Touch made.txt: Created made.txt in the working directory (/work).', 'idle'],
  ]);
  assert.ok(!finished.session._needsAttention);
  finished.until(200);
  assert.deepEqual(finished.take(), []);

  // The registry after the end-of-turn title, by a few milliseconds (the end of this recording): the title is looked at again.
  const r = replayer();
  const steps = recordings['question answered, the registry a few ms after the end-of-turn title'];
  r.play(steps);
  r.take();
  r.until(30);
  assert.deepEqual(r.take(), []);
  assert.ok(!r.session._needsAttention);

  // The same with no question: the title of the end says idle while the registry still says busy.
  const turn = replayer();
  turn.write({ status: 'busy' });
  turn.play([
    { t: 1, osc: ['0', '◐ Ready reply'] },
    { t: 1, osc: ['9', '4;3;'] },
    { t: 3, osc: ['0', '✳ Ready reply'] },
    { t: 3, osc: ['9', '4;0;'] },
  ]);
  turn.write({ status: 'idle' });
  assert.deepEqual(turn.take(), [
    ['cli-busy-state', 's1', true],
    ['cli-busy-state', 's1', false],
  ]);
  turn.until(10);
  assert.deepEqual(turn.take(), []);
  assert.ok(!turn.session._needsAttention);
});

test('a registry that comes a few milliseconds after the idle title of a question is looked at again', () => {
  const r = replayer();
  const steps = recordings['question answered with Enter'].filter((step) => step.reg?.waitingFor !== 'input needed');
  r.write({ status: 'busy' });
  r.play(steps, 10.54);
  assert.deepEqual(r.take(), [
    ['cli-busy-state', 's1', true],
    ['cli-busy-state', 's1', false],
  ]);
  r.write({ status: 'waiting', waitingFor: 'input needed' });
  r.until(10.9);
  assert.deepEqual(r.take(), [NEEDS]);
  assert.equal(r.session._needsAttention, true);
});

test('a question is told by its notice when the registry is late for the title too, or is not there', () => {
  const r = replayer();
  const steps = recordings['question answered with Enter'].filter((step) => !step.reg);
  r.play(steps, 16.5);
  // No registry at all: what it was before (the question's notice is a finished turn).
  assert.deepEqual(r.take(), [
    ['cli-busy-state', 's1', true],
    ['cli-busy-state', 's1', false],
    ['terminal-notification', 's1', NOTICE, 'idle'],
  ]);
  assert.ok(!r.session._needsAttention);

  // The registry is slow to say it, longer than the look that follows the title: the question's notice is another look.
  const late = replayer();
  late.write({ status: 'busy' });
  late.play(steps, 10.54);
  late.take();
  late.until(11);
  late.write({ status: 'waiting', waitingFor: 'input needed' });
  late.play([{ t: 16.5, osc: ['9', NOTICE] }]);
  assert.deepEqual(late.take(), [NEEDS, ['terminal-notification', 's1', NOTICE, null]]);
  assert.equal(late.session._needsAttention, true);
});

test('nothing changes when the session reads status records: they say what the registry says', () => {
  const r = replayer();
  r.write({ status: 'waiting', waitingFor: 'input needed' });
  r.play([
    { t: 0, osc: ['7501', 'state=working:app=claude-code'] },
    { t: 1, osc: ['9', '4;3;'] },
    { t: 2, osc: ['0', '✳ AskUserQuestion red or blue'] },
    { t: 2, osc: ['9', '4;0;'] },
  ]);
  assert.deepEqual(r.take(), [
    ['cli-busy-state', 's1', true],
    ['cli-busy-state', 's1', false],
  ]);
  assert.ok(!r.session._needsAttention);
  r.until(10);
  assert.deepEqual(r.take(), []);
});
