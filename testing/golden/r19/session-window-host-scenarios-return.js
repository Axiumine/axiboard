// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The main window's side of session windows: a closed window's panes come back, reattaching, a session window's starts.
// Part of session-window-host-scenarios.js, which says what these scenarios drive and loads it after its own.
const { SCENARIOS, run, runEach, leaf, split, PROJECT, popOut } = require('./session-window-host-scenarios-base');

// ---- A closed window's panes come back ----

/** The window of S1 and S2 that closes, S1's shadow in the main window. @param {import('./types').TileLayout[]} [more] */
const returning = (more = []) => [{ id: 'w1', scope: 'window:W', tree: split(leaf('S1'), leaf('S2')) }, ...more];

SCENARIOS['returning-graft'] = (golden) =>
  runEach(golden, [
    [
      'into a main layout',
      { late: returning([{ id: 'm1', scope: 'main', tree: split(leaf('S1'), leaf('S4')) }]) },
      async (p, add) => {
        await popOut(p, 'S1');
        p.w.tileState.tree = p.config.layouts[1]?.tree ?? null;
        await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
        add("the window's panes replace the placeholder's leaf in the main layout (the window layout is gone); the layout drawn is refreshed; S1 is reattached", {});
      },
    ],
    [
      'overview open',
      { late: returning([{ id: 'm1', scope: 'main', tree: split(leaf('S1'), leaf('S4')) }]) },
      async (p, add) => {
        await popOut(p, 'S1');
        p.config.overviewOpen = true;
        p.w.tileState.tree = p.config.layouts[1]?.tree ?? null;
        await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
        add('the overview open: it is refreshed, not the layout', {});
      },
    ],
    [
      'into the overview dock',
      { late: returning() },
      async (p, add) => {
        await popOut(p, 'S1');
        p.config.dock = split(leaf('S1'), leaf('S6'));
        p.config.overviewOpen = true;
        await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
        add('no main layout has S1, the dock does: the panes graft into the dock, saved; the overview is refreshed', { dock: p.config.dock });
      },
    ],
    [
      'as a new layout, shown alone',
      { late: returning() },
      async (p, add) => {
        const entry = await popOut(p, 'S1');
        entry.element.classList.add('visible');
        p.w.activeSessionId = 'S1';
        await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
        add('nowhere to go: a layout of their own (main scope); S1 was shown alone: its layout is synced', {});
      },
    ],
    [
      'as a new layout, hidden',
      { late: returning() },
      async (p, add) => {
        const entry = await popOut(p, 'S1');
        p.w.activeSessionId = 'S1';
        entry.element.classList.remove('visible');
        await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
        add('the session in focus is not on screen: nothing to refresh', {});
      },
    ],
    [
      'dock without the session',
      { late: returning() },
      async (p, add) => {
        await popOut(p, 'S1');
        p.config.dock = split(leaf('S8'), leaf('S9'));
        await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
        add("a dock that has none of the window's sessions is left alone", { dock: p.config.dock });
      },
    ],
    [
      'no window layout',
      {
        late: [
          { id: 'm1', scope: 'main', tree: leaf('S1') },
          { id: 'w9', scope: 'window:W', tree: leaf('S7') },
        ],
      },
      async (p, add) => {
        await popOut(p, 'S1');
        await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
        add('no window layout holds S1: nothing is grafted, S1 is reattached', {});
      },
    ],
    [
      'no store',
      { without: ['tileStore'] },
      async (p, add) => {
        await popOut(p, 'S1');
        await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
        add('without tileStore: only the reattach', {});
      },
    ],
    [
      'no graftTile',
      { late: returning(), without: ['graftTile'] },
      async (p, add) => {
        await popOut(p, 'S1');
        await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
        add('without graftTile: only the reattach', {});
      },
    ],
  ]);

// ---- Reattaching a session that comes back ----

SCENARIOS['reattach'] = (golden) =>
  runEach(golden, [
    [
      'laid out',
      {},
      async (p, add) => {
        const entry = await popOut(p, 'S1', { projectId: 'p1' });
        entry.element.__rect = { width: 800, height: 600 };
        p.w.terminalWriteBuffers.set('S1', { timerId: p.w.setTimeout(() => p.log.push('buffer timer ran'), 50), rafId: p.w.requestAnimationFrame(() => p.log.push('buffer frame ran')) });
        add('before: a pending write buffer and a timer and a frame of it', { buffers: p.w.terminalWriteBuffers.size });
        const result = await p.w.reattachHere('S1');
        add('the buffer is dropped (timer and frame cleared), the terminal reset, held, reattached (replay coming), unshadowed, fitted and the PTY sized', { result, buffers: p.w.terminalWriteBuffers.size });
        p.env.clock?.tick(100);
        add('100 ms later the cleared timer and frame never ran', {});
        await p.env.emit('onTerminalReplayed', 'S1');
        p.w.openSessions.get('S1').terminal.parse();
        add('the replay ended: it answers', {});
      },
    ],
    [
      'plain terminal',
      {},
      async (p, add) => {
        const entry = await popOut(p, 'T1', { type: 'terminal', projectId: 'p2', trackId: 't3' });
        entry.element.__rect = { width: 10, height: 10 };
        await p.w.reattachHere('T1');
        add('a plain terminal: plain true and its type, project and track', {});
        const other = await popOut(p, 'T2', { type: 'terminal' });
        other.element.__rect = { width: 10, height: 10 };
        await p.w.reattachHere('T2');
        add('with no project or track: null for both', {});
      },
    ],
    [
      'started again',
      {},
      async (p, add) => {
        const entry = await popOut(p, 'S1');
        entry.element.__rect = { width: 800, height: 600 };
        p.config.openTerminal = () => Promise.resolve({ ok: true, reattached: false });
        await p.w.reattachHere('S1');
        add('it had ended and main started it again: no replay to wait for, no mcp, answers at once', {});
      },
    ],
    [
      'hidden',
      {},
      async (p, add) => {
        const entry = await popOut(p, 'S1');
        p.w.activePtyIds.add('S1');
        entry.terminal.cols = 90;
        entry.terminal.rows = 30;
        await p.w.reattachHere('S1');
        add('hidden (no box) but laid out before: the PTY is sized now, not fitted', {});
      },
    ],
    [
      'never fitted',
      {},
      async (p, add) => {
        p.know('S1');
        await p.env.emit('onSessionOwnerChanged', 'S1', 'window', false);
        await p.w.reattachHere('S1');
        add('a terminal made here and never fitted: no resize, waiting for its first fit', {});
        p.w.openSessions.get('S1').terminal.resize(100, 30);
        add('its first fit changes its size: laid out', {});
      },
    ],
    [
      'never fitted but visible',
      {},
      async (p, add) => {
        p.know('S1');
        await p.env.emit('onSessionOwnerChanged', 'S1', 'window', false);
        p.w.openSessions.get('S1').element.__rect = { width: 500, height: 400 };
        await p.w.reattachHere('S1');
        add('never fitted but on screen now: fitted and sized', {});
      },
    ],
    [
      'fails',
      {},
      async (p, add) => {
        const entry = await popOut(p, 'S1');
        p.config.openTerminal = () => Promise.resolve({ ok: false, error: 'the session is gone' });
        const result = await p.w.reattachHere('S1');
        add('main cannot reattach: said in a warning and in the terminal, closed, unshadowed', { result });
        const other = await popOut(p, 'S2');
        p.config.openTerminal = () => Promise.resolve({ ok: false });
        await p.w.reattachHere('S2');
        add('no reason: the default', { closed: other.closed });
        const third = await popOut(p, 'S3');
        p.config.openTerminal = () => Promise.resolve(undefined);
        await p.w.reattachHere('S3');
        add('no answer at all: the same', { closed: third.closed, first: entry.closed });
      },
    ],
    [
      'twice at once',
      {},
      async (p, add) => {
        await popOut(p, 'S1');
        /** @type {(v: import('./types').TerminalResult) => void} */
        let answer = () => {};
        p.config.openTerminal = () =>
          new Promise((resolve) => {
            answer = resolve;
          });
        const first = await p.start((w) => w.reattachHere('S1'));
        const second = await p.start((w) => w.reattachHere('S1'));
        add('the second call while one is under way does nothing', { first: p.outcome(first), second: p.outcome(second) });
        answer({ ok: true, reattached: true });
        await p.env.settle();
        add('the first finishes and lets the guard go', { first: p.outcome(first) });
      },
    ],
    [
      'unknown',
      {},
      async (p, add) => {
        add('a session nobody knows: nothing', { result: await p.call((w) => w.reattachHere('ZZ')) });
      },
    ],
    [
      'mcp off',
      {},
      async (p, add) => {
        const entry = await popOut(p, 'S1');
        entry.element.__rect = { width: 800, height: 600 };
        p.config.openTerminal = () => Promise.resolve({ ok: true, reattached: true });
        await p.w.reattachHere('S1');
        add('no mcpActive in the answer: false', {});
      },
    ],
    [
      'no setSessionMcpActive',
      { without: ['setSessionMcpActive'] },
      async (p, add) => {
        const entry = await popOut(p, 'S1');
        entry.element.__rect = { width: 800, height: 600 };
        await p.w.reattachHere('S1');
        add('without it: skipped', {});
      },
    ],
  ]);

// ---- A session window's starts ----

SCENARIOS['run-for-launch'] = (golden) =>
  run(golden, {}, async (p, add) => {
    const { w } = p;
    p.config.tileRekeys = { N1: 'N1-rekeyed' };
    await p.env.emit('onSessionWindowRun', 'launchNewSession', [PROJECT, { model: 'sonnet' }, { focus: true, label: 'x' }], 'W1');
    add('started here without focus (the options kept), the new terminal marked unfitted, then moved to the window under its current id', {});
    await p.env.emit('onSessionWindowRun', 'launchNewSession', [PROJECT], 'W1');
    add('no options: null and { focus: false } alone', {});
    p.config.launch = 'none';
    await p.env.emit('onSessionWindowRun', 'launchNewSession', [PROJECT, null, null], 'W2');
    add('a start that gives no id: nothing is moved', {});
    p.config.launch = 'id';
    await p.env.emit('onSessionWindowRun', 'launchNewSession', 'not a list', 'W2');
    await p.env.emit('onSessionWindowRun', 'somethingElse', [PROJECT], 'W2');
    add('arguments that are not a list, or a start it does not know: nothing', {});
    w.tileCurrentId = (id) => id; // R23: no re-key is what its absence gave
    await p.env.emit('onSessionWindowRun', 'launchNewSession', [PROJECT, null, {}], 'W3');
    add('without tileCurrentId the id as it is', {});
    w.launchNewSession = () => Promise.reject(new Error('could not start'));
    await p.env.emit('onSessionWindowRun', 'launchNewSession', [PROJECT], 'W4');
    add('a start that fails: said', {});
    w.launchNewSession = () => Promise.resolve(42);
    await p.env.emit('onSessionWindowRun', 'launchNewSession', [PROJECT], 'W5');
    add('an id that is not a string: nothing is moved', {});
  });

SCENARIOS['run-for-terminal'] = (golden) =>
  run(golden, {}, async (p, add) => {
    p.makeEntry('T2', { type: 'terminal' });
    p.config.tileRekeys = { T2: 'T2-rekeyed' };
    await p.env.emit('onSessionWindowRun', 'openRawTerminalSession', [{ sessionId: 'T1', type: 'terminal', projectPath: '/demo/app' }], 'W1');
    add('a new terminal: opened here without showing, projects reloaded, marked unfitted, moved', {});
    await p.env.emit('onSessionWindowRun', 'openRawTerminalSession', [{ sessionId: 'T2', type: 'terminal' }], 'W2');
    add('one this window already had (maybe laid out): not marked unfitted; moved under its current id', {});
    p.config.rawResult = { ok: false };
    await p.env.emit('onSessionWindowRun', 'openRawTerminalSession', [{ sessionId: 'T3', type: 'terminal' }], 'W3');
    add('it did not open: nothing is moved', {});
    p.config.rawResult = { ok: true };
    await p.env.emit('onSessionWindowRun', 'openRawTerminalSession', [{ type: 'terminal' }], 'W4');
    await p.env.emit('onSessionWindowRun', 'openRawTerminalSession', [], 'W4');
    add('a session with no id, or none: nothing', {});
  });

SCENARIOS['listener-failures'] = (golden) =>
  run(golden, {}, async (p, add) => {
    p.know('S1');
    p.w.createTerminalEntry = () => {
      throw new Error('no terminal');
    };
    /** @type {string | null} */
    let thrown = null;
    try {
      await p.env.emit('onSessionOwnerChanged', 'S1', 'window', false);
    } catch (error) {
      thrown = String(error);
    }
    add('a synchronous failure in following an owner change is not caught: it comes out of the listener', { thrown });
    p.w.createTerminalEntry = (session) => p.makeEntry(session.sessionId);
    await popOut(p, 'S2');
    p.config.openTerminal = () => Promise.reject(new Error('ipc down'));
    await p.env.emit('onSessionOwnerChanged', 'S2', 'returning', false);
    add('a failure while it comes back (async): said, not thrown', {});
    p.w.launchNewSession = () => {
      throw new Error('no start');
    };
    await p.env.emit('onSessionWindowRun', 'launchNewSession', [PROJECT], 'W1');
    add("a session window's start that throws: said with its name", {});
  });

SCENARIOS['mark-unfitted'] = (golden) =>
  run(golden, {}, async (p, add) => {
    const { w } = p;
    const a = p.makeEntry('S1', {}, { cols: 80, rows: 24 });
    const b = p.makeEntry('S2', {}, { cols: 80, rows: 24 });
    b.unfitted = false;
    const c = p.makeEntry('S3', {}, { cols: 80, rows: 24 });
    c.terminal.onResize = undefined;
    w.markUnfitted(null);
    w.markUnfitted(undefined);
    w.markUnfitted(a);
    w.markUnfitted(a);
    w.markUnfitted(b);
    w.markUnfitted(c);
    add('a terminal is marked once; null does nothing; one already decided is left; one with no onResize is just marked', {});
    a.terminal.resize(80, 20);
    a.terminal.resize(81, 20);
    add('the first size change clears it and lets go of the listener', {});
  });
