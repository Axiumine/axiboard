// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The session window's side: relayed starts, adopting a session moved here, leaving and the window closing.
// Part of session-window-scenarios.js, which says what these scenarios drive and loads it after its own.
const { SCENARIOS, runWindow, runEach, PROJECT, NEW_STATE } = require('./session-window-scenarios-base');

// ---- Relays: starts the main window makes ----

/** The state main sends of a session it started. @param {import('./types').SessionWindowPage} p @param {import('./types').MainState} [state] */
const mainKnows = (p, state = NEW_STATE) => {
  p.config.states = [state];
};

SCENARIOS['launch-focus'] = (golden) =>
  runWindow(golden, {}, async (p, add) => {
    p.know('S1');
    mainKnows(p);
    p.w.activeSessionId = 'S1';
    const box = await p.start((w) => w.launchNewSession(PROJECT, { model: 'sonnet' }, { focus: true, label: 'x' }));
    add('asked of the main window (focus forced false, other options kept); the start waits', { launch: p.outcome(box) });
    await p.env.emit('onMoveSessionToWindow', 'N1');
    add('main handed the session over: adopted (quiet), its replies held; then shown here', { launch: p.outcome(box) });
    await p.env.emit('onTerminalReplayed', 'N1');
    p.w.openSessions.get('N1').terminal.parse();
    add('the replay ends', {});
  });

SCENARIOS['launch-no-focus'] = (golden) =>
  runWindow(golden, {}, async (p, add) => {
    p.know('S1');
    mainKnows(p);
    p.w.activeSessionId = 'S1';
    const box = await p.start((w) => w.launchNewSession(PROJECT, undefined, { focus: false }));
    add('no session options: null; focus false', { launch: p.outcome(box) });
    await p.env.emit('onMoveSessionToWindow', 'N1');
    add('adopted, not shown', { launch: p.outcome(box) });
    const second = await p.start((w) => w.launchNewSession(PROJECT));
    add('no options at all: focus true by default', { launch: p.outcome(second) });
  });

SCENARIOS['launch-two-in-order'] = (golden) =>
  runWindow(golden, {}, async (p, add) => {
    p.know('S1');
    p.config.states = [
      { ...NEW_STATE, sessionId: 'N1' },
      { ...NEW_STATE, sessionId: 'N2' },
    ];
    const first = await p.start((w) => w.launchNewSession(PROJECT, null, { focus: false }));
    const second = await p.start((w) => w.launchNewSession({ projectPath: '/demo/two' }, null, { focus: false }));
    add('two starts wait', { first: p.outcome(first), second: p.outcome(second) });
    await p.env.emit('onMoveSessionToWindow', 'N1');
    add('the first session handed over settles the oldest relay', { first: p.outcome(first), second: p.outcome(second) });
    await p.env.emit('onMoveSessionToWindow', 'N2');
    add('the second settles the other', { first: p.outcome(first), second: p.outcome(second) });
  });

SCENARIOS['launch-refused'] = (golden) =>
  runWindow(golden, {}, async (p, add) => {
    p.config.run = () => Promise.resolve(false);
    const box = await p.start((w) => w.launchNewSession(PROJECT, null, {}));
    add('main refuses: a warning, the start ends with nothing', { launch: p.outcome(box) });
  });

SCENARIOS['launch-error'] = (golden) =>
  runWindow(golden, {}, async (p, add) => {
    p.config.run = () => Promise.reject(new Error('ipc down'));
    const box = await p.start((w) => w.launchNewSession(PROJECT, null, {}));
    add('asking fails: a warning, the start ends with nothing', { launch: p.outcome(box) });
    p.config.run = () => {
      throw new Error('sync failure');
    };
    const second = await p.start((w) => w.launchNewSession(PROJECT, null, {}));
    add('a call that throws is the same', { launch: p.outcome(second) });
  });

SCENARIOS['launch-timeout'] = (golden) =>
  runWindow(golden, {}, async (p, add) => {
    p.know('S1');
    p.w.activeSessionId = 'S1';
    mainKnows(p);
    const box = await p.start((w) => w.launchNewSession(PROJECT, null, {}));
    p.env.clock?.tick(19999);
    await p.env.settle();
    add('19999 ms: still waiting', { launch: p.outcome(box) });
    p.env.clock?.tick(1);
    await p.env.settle();
    add('20 s: gives up with a warning', { launch: p.outcome(box) });
    await p.env.emit('onMoveSessionToWindow', 'N1');
    add('the session that comes late has no relay: it is placed beside the active one', { launch: p.outcome(box) });
  });

SCENARIOS['terminal-relay'] = (golden) =>
  runWindow(golden, {}, async (p, add) => {
    const { w } = p;
    p.know('S1');
    w.activeSessionId = 'S1';
    w.activePtyIds.add('T1');
    const live = await p.start((ww) => ww.openRawTerminalSession({ sessionId: 'T1', type: 'terminal' }, { show: true }));
    add("a terminal that runs is reattached here by the page's own function", { result: p.outcome(live) });
    w.eval("replayExpected.add('T2')");
    const expected = await p.start((ww) => ww.openRawTerminalSession({ sessionId: 'T2', type: 'terminal' }));
    add('one being adopted is too', { result: p.outcome(expected) });
    const noId = await p.start((ww) => ww.openRawTerminalSession({ type: 'terminal' }, {}));
    add("a session with no id goes to the page's function", { result: p.outcome(noId) });
    const none = await p.start((ww) => ww.openRawTerminalSession(null));
    add('and so does none', { result: p.outcome(none) });
    p.know('T3', { type: 'terminal' });
    const fresh = await p.start((ww) => ww.openRawTerminalSession({ sessionId: 'T3', type: 'terminal', projectPath: '/demo/app' }, {}));
    add('a new terminal is started by the main window (show false), under its id', { result: p.outcome(fresh) });
    await p.env.emit('onMoveSessionToWindow', 'T3');
    add('handed over and adopted: the answer says reattached, and the terminal is shown', { result: p.outcome(fresh) });
    p.know('T4', { type: 'terminal' });
    const quiet = await p.start((ww) => ww.openRawTerminalSession({ sessionId: 'T4', type: 'terminal' }, { show: false }));
    await p.env.emit('onMoveSessionToWindow', 'T4');
    add('show false: adopted and not shown', { result: p.outcome(quiet) });
    p.config.run = () => Promise.resolve(false);
    const refused = await p.start((ww) => ww.openRawTerminalSession({ sessionId: 'T5', type: 'terminal' }, {}));
    add('main refuses: the error text', { result: p.outcome(refused) });
  });

// ---- Adopting a session main moved here ----

SCENARIOS['adopt-without-relay'] = (golden) =>
  runWindow(golden, {}, async (p, add) => {
    p.know('S1');
    p.know('M1');
    await p.env.emit('onMoveSessionToWindow', 'M1');
    add('with no session in focus: adopted and shown quietly, no split', {});
    p.w.activeSessionId = 'S1';
    p.know('M2');
    await p.env.emit('onMoveSessionToWindow', 'M2');
    add('one nobody waits for goes beside the session in focus', {});
    delete p.w.placeTileSplit;
    p.know('M3');
    await p.env.emit('onMoveSessionToWindow', 'M3');
    add('with no placeTileSplit: adopted, not placed', {});
  });

SCENARIOS['adopt-rekeyed-and-unknown'] = (golden) =>
  runWindow(
    golden,
    {
      localStorage: { 'sessionRekeys.v1': JSON.stringify([['M1', 'M2']]) },
    },
    async (p, add) => {
      p.know('M2');
      p.know('T1', { type: 'terminal' });
      p.config.rawResult = { ok: true };
      const relay = await p.start((w) => w.openRawTerminalSession({ sessionId: 'M1', type: 'terminal' }, { show: false }));
      add('a terminal relay under the id M1', { result: p.outcome(relay) });
      await p.env.emit('onMoveSessionToWindow', 'M1');
      add('main moved it under M1, which became M2: the relay is found by the moved id; it is opened under M2', { result: p.outcome(relay) });
      const lost = await p.start((w) => w.launchNewSession(PROJECT, null, { focus: false }));
      await p.env.emit('onMoveSessionToWindow', 'GONE');
      add('a session this window cannot describe: the waiting start ends with nothing', { launch: p.outcome(lost) });
      await p.env.emit('onMoveSessionToWindow', 'GONE-TOO');
      add('and with no relay waiting it is simply dropped', {});
    },
  );

SCENARIOS['adopt-fails'] = (golden) =>
  runEach(golden, [
    [
      'entry closed',
      { window: 'session', sessionId: 'S1' },
      async (p, add) => {
        p.know('M1');
        p.config.openMode = 'closed';
        const box = await p.start((w) => w.launchNewSession(PROJECT, null, { focus: true }));
        await p.env.emit('onMoveSessionToWindow', 'M1');
        add('the terminal opened closed: not adopted, the start ends with nothing, nothing is shown', { launch: p.outcome(box) });
      },
    ],
    [
      'no entry',
      { window: 'session', sessionId: 'S1' },
      async (p, add) => {
        p.know('M1');
        p.w.activeSessionId = 'S1';
        p.config.openMode = 'none';
        await p.env.emit('onMoveSessionToWindow', 'M1');
        add('openSession left no terminal: not adopted, not placed', {});
      },
    ],
    [
      'open throws',
      { window: 'session', sessionId: 'S1' },
      async (p, add) => {
        p.know('M1');
        p.config.openMode = 'throw';
        const box = await p.start((w) => w.launchNewSession(PROJECT, null, { focus: true }));
        await p.env.emit('onMoveSessionToWindow', 'M1');
        add('openSession throws: a warning, the ids are let go (replay expectation, quiet), the relay is still waiting', { launch: p.outcome(box) });
        p.env.clock?.tick(20000);
        await p.env.settle();
        add('and ends at its time limit', { launch: p.outcome(box) });
      },
    ],
  ]);

SCENARIOS['adopt-quiet'] = (golden) =>
  runWindow(golden, {}, async (p, add) => {
    const { w } = p;
    p.know('S1');
    p.know('M1');
    w.showSession('S1');
    w.eval("sessionWindowQuiet.add('Q1')");
    w.showSession('Q1');
    w.showSession('S1');
    add("a quiet id's showSession does nothing; others pass through", {});
    w.eval("sessionWindowQuiet.delete('Q1')");
    await p.env.emit('onMoveSessionToWindow', 'M1');
    add('M1 adopted: its terminal was made while it was expected (held until its replay ends), the showSession of openSession was swallowed, the sets are empty again', {});
  });

// ---- Leaving, and the window closing ----

SCENARIOS['leave-session-window'] = (golden) =>
  runWindow(golden, {}, async (p, add) => {
    const { w } = p;
    for (const id of ['S1', 'S2', 'S3']) {
      p.makeEntry(id);
      w.activePtyIds.add(id);
    }
    w.activeSessionId = 'S2';
    await p.env.emit('onSessionOwnerChanged', 'S1', 'main', true);
    add("it is this window's: nothing", {});
    await p.env.emit('onSessionOwnerChanged', 'ZZ', 'main', false);
    add('an unknown session: nothing', {});
    const gone = w.openSessions.get('S1');
    await p.env.emit('onSessionOwnerChanged', 'S1', 'main', false);
    add('another window took S1 (not the one shown): mute shadow, out of the split, destroyed without its history or saved terminal; the shown one stays', {
      leaving: { shadow: gone.shadow, disableStdin: gone.terminal.options.disableStdin },
    });
    const shown = w.openSessions.get('S2');
    await p.env.emit('onSessionOwnerChanged', 'S2', 'window', false);
    add('the shown session left: the first one that remains is shown', { leaving: { shadow: shown.shadow, disableStdin: shown.terminal.options.disableStdin } });
    await p.env.emit('onSessionOwnerChanged', 'S3', 'window', false);
    add('the last one leaves: nothing to show', {});
    p.makeEntry('S4');
    delete w.removeFromSplit;
    await p.env.emit('onSessionOwnerChanged', 'S4', 'window', false);
    add('without removeFromSplit it still leaves', {});
  });

SCENARIOS['process-exit-closes'] = (golden) =>
  runWindow(golden, {}, async (p, add) => {
    const { w } = p;
    p.makeEntry('S1');
    p.makeEntry('S2');
    await p.env.emit('onProcessExited', 'ZZ');
    p.env.clock?.tick(0);
    add('an unknown session ended: nothing is scheduled', {});
    await p.env.emit('onProcessExited', 'S1');
    add('S1 ended: the check is scheduled for after app.js dealt with it', {});
    w.openSessions.delete('S1');
    p.env.clock?.tick(0);
    add('S2 is left: the window stays', {});
    await p.env.emit('onProcessExited', 'S2');
    w.openSessions.delete('S2');
    p.env.clock?.tick(0);
    add('the last one ended and was removed: the window closes', {});
    p.makeEntry('S3');
    await p.env.emit('onProcessExited', 'S3');
    p.env.clock?.tick(0);
    add('an exit whose entry is still there at the check: the window stays', {});
  });
