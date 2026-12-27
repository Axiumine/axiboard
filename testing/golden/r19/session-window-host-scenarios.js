// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The main window's side of the session windows (session-window-host.js; later
// views/session-window/host): the gate, Open in new window and its menu items,
// the shadow and its placeholder ("In its own window · Bring back · Show window"),
// owner changes ('window', 'main', 'returning'), the panes that come back, the
// reattach with its replay and its resize, a session window's starts, and the
// re-keys it remembers. Driven through the page's globals, DOM events and the fake
// window.api's listeners (session-window-page.js loads session-window.js too: the
// host calls its muteTerminalInput, holdTerminalReplies, endTerminalReplay,
// rememberSessionRekey and dropStaleWindowLayouts), so the same scenarios run
// before and after the conversion (test/session-window-host-golden.test.js).
// Goldens: testing/golden/r19/__goldens__/session-window-host-*.json.
//
// What a module has to keep (found by reading the legacy file):
// 1. THE GATE (sessionWindowsHere): window.api.openSessionWindow exists, no
//    PROJECT_WINDOW, no SESSION_WINDOW. Only then, at load, in this order:
//    dropStaleWindowLayouts(scope startsWith 'window:'), then window.api listeners
//    onSessionOwnerChanged, onSessionWindowRun, onProcessExited, onSessionDetected,
//    onSessionForked. The functions exist in every window.
// 2. THE PLACEHOLDER: `div.session-popout-placeholder` appended to the terminal's
//    container (entry.element) holding span.session-popout-text "In its own window"
//    and div.session-popout-actions with two `button[type=button].tile-resume-btn`:
//    `session-popout-back` "Bring back", then `session-popout-show` "Show window".
//    dragenter / dragover / dragleave / drop are stopped on it; a button's click is
//    stopped too. It is built once (entry.popOutPlaceholder); the container gets
//    `popped-out`.
// 3. markPoppedOut: shadow = true, closed = false, mute, class, window.terminalGpu.hold(id, true, terminal),
//    placeholder, ONE focus guard on terminal.textarea (entry.popOutFocusGuard,
//    never removed: it focuses the placeholder's first button while entry.shadow),
//    the focus moved at once when it is inside the container, then
//    refreshTileHeaderButtons. clearPoppedOut (only for a shadow): shadow false, mute,
//    class off, gpu hold false, placeholder removed (entry.popOutPlaceholder = null),
//    refreshTileHeaderButtons.
// 4. terminalHere makes the terminal of a session sessionMap knows (createTerminalEntry)
//    and marks it unfitted (entry.unfitted = true, one terminal.onResize listener that
//    sets it false and disposes itself); a session sessionMap does not know makes none.
// 5. reattachHere (entry.reattaching guards it): drops the pending write buffer
//    (clearTimeout, cancelAnimationFrame, delete), terminal.reset(), holdTerminalReplies,
//    window.api.openTerminal(id, projectPath, plain, plain ? { type: 'terminal', projectId, trackId } : null),
//    endTerminalReplay, then failure (warn, "\r\nError: <reason>\r\n" written, closed = true,
//    clearPoppedOut) or success (closed = false, clearPoppedOut, setSessionMcpActive(id, !!mcpActive),
//    safeFit when laid out, resizeTerminal(id, cols, rows) when laid out or not unfitted).
// 6. THE ORDER of an owner change to 'returning': graftSessionWindowLayout, showReturnedPanes
//    (overview open, else the layout drawn, else the session alone and visible), then reattachHere.
// 7. runForSessionWindow: launchNewSession(project, options, { ...opts, focus: false }) or
//    openRawTerminalSession(session, { show: false }) (+ loadProjects when ok); a new terminal
//    is marked unfitted; moveSessionToWindow(tileCurrentId(id), windowId).
const { SCENARIOS, run, runEach, typesOf, leaf, describe, popOut, legacySessionWindowHost } = require('./session-window-host-scenarios-base');
const { GOLDENS } = require('./common');

// ---- Load and the gate ----

SCENARIOS['load-main'] = (golden) =>
  run(
    golden,
    {
      keepLoad: true,
      layouts: [
        { id: 'w1', scope: 'window:S1', tree: leaf('S1') },
        { id: 'm1', scope: 'main', tree: leaf('S2') },
        { id: 'w2', scope: 'window:S5', tree: leaf('S5') },
      ],
    },
    async (p, add) => {
      add("loaded in the main window: the stale window layouts dropped once, then the listeners in order (the replay end is session-window.js's)", {
        listeners: p.listeners(),
        types: typesOf(p.w),
        gate: p.w.sessionWindowsHere(),
      });
    },
  );

SCENARIOS['gate'] = async (golden) => {
  /** @type {import('./types').Step[]} */
  const steps = [];
  const know = (/** @type {import('./types').SessionWindowPage} */ p) => {
    p.know('S1');
    return p.w.sessionMap.get('S1');
  };
  /** @type {Array<[string, import('./types').SessionWindowPageOptions]>} */
  const kinds = [
    ['main window', {}],
    ['project window', { window: 'project' }],
    ['session window', { window: 'session', sessionId: 'S1' }],
  ];
  for (const [label, opts] of kinds) {
    const out = await run(golden, { keepLoad: true, ...opts }, async (p, add) => {
      const session = know(p);
      add('gate and what hangs on it', {
        here: p.w.sessionWindowsHere(),
        listeners: p.listeners(),
        popOut: p.w.popOutSession('S1'),
        menu: describe(p.w.sessionWindowMenuItems(session)),
      });
    });
    steps.push(...out.steps.map((s) => ({ ...s, step: `${label}: ${s.step}` })));
  }
  const out = await run(golden, {}, async (p, add) => {
    const session = know(p);
    p.w.api = {};
    add('an api with no openSessionWindow: closed', { here: p.w.sessionWindowsHere(), popOut: p.w.popOutSession('S1'), menu: describe(p.w.sessionWindowMenuItems(session)) });
    p.w.api = undefined;
    add('no api at all: closed', { here: p.w.sessionWindowsHere(), menu: describe(p.w.sessionWindowMenuItems(session)) });
  });
  steps.push(...out.steps.map((s) => ({ ...s, step: `no api: ${s.step}` })));
  return { steps };
};

// ---- Open in new window, Show window, Bring back, the menu items ----

SCENARIOS['pop-out'] = (golden) =>
  run(golden, {}, async (p, add) => {
    const { w } = p;
    p.know('S1');
    p.know('S2', { archived: 1 });
    p.makeEntry('S3');
    w.sessionMap.delete('S3');
    add('a known session moves to a window', { result: await p.call((ww) => ww.popOutSession('S1')) });
    add('an archived one is refused', { result: await p.call((ww) => ww.popOutSession('S2')) });
    add('an unknown one is refused', { result: await p.call((ww) => ww.popOutSession('ZZ')) });
    add('a session only the open terminals know is found there', { result: await p.call((ww) => ww.popOutSession('S3')) });
    p.env.fake.setResult('openSessionWindow', () => Promise.reject(new Error('no window')));
    add('the window cannot open: said, not thrown (the answer is still true)', { result: await p.call((ww) => ww.popOutSession('S1')) });
    add('Show window asks main to bring the window forward', {
      result: await p.call((ww) => {
        ww.showSessionWindow('S1');
        return null;
      }),
    });
    p.env.fake.setResult('focusSessionWindow', () => Promise.reject(new Error('gone')));
    add('Show window that fails says so', {
      result: await p.call((ww) => {
        ww.showSessionWindow('S1');
        return null;
      }),
    });
  });

SCENARIOS['menu-items'] = (golden) =>
  run(golden, {}, async (p, add) => {
    const { w } = p;
    const normal = p.know('S1');
    const shadowed = p.know('S2');
    const archived = p.know('S3', { archived: 1 });
    await popOut(p, 'S2');
    add('a session here: Open in new window (with its icon)', { menu: describe(w.sessionWindowMenuItems(normal)) });
    const items = w.sessionWindowMenuItems(normal);
    items[0]?.onClick();
    await p.env.settle();
    add('its click opens the window', { menu: 'clicked' });
    const shadowItems = w.sessionWindowMenuItems(shadowed);
    add('a session in a window: Show window (icon) and Bring back (no icon)', { menu: describe(shadowItems) });
    shadowItems[0]?.onClick();
    shadowItems[1]?.onClick();
    await p.env.settle();
    add('their clicks: focus and close the window', { menu: 'clicked' });
    add('no items for an archived session, one with no id, or none', {
      archived: describe(w.sessionWindowMenuItems(archived)),
      noId: describe(w.sessionWindowMenuItems({})),
      none: describe(w.sessionWindowMenuItems(null)),
      undef: describe(w.sessionWindowMenuItems(undefined)),
    });
    w.ICONS.popOut = () => ''; // R23: the module holds ICONS; no icon is what its absence gave
    add('without ICONS the icon is empty', { menu: describe(w.sessionWindowMenuItems(normal)).map((i) => i.icon) });
  });

// ---- The shadow and its placeholder ----

SCENARIOS['placeholder'] = (golden) =>
  run(golden, {}, async (p, add) => {
    const { w } = p;
    for (const type of ['click', 'dragenter', 'dragover', 'dragleave', 'drop']) {
      p.doc.getElementById('terminals').addEventListener(type, () => p.log.push(`reached #terminals: ${type}`));
    }
    const entry = await popOut(p, 'S1');
    add('another window shows S1: a shadow (mute, popped-out, gpu hold) under its placeholder, in the container', { disabled: entry.terminal.options.disableStdin });
    await p.env.emit('onSessionOwnerChanged', 'S1', 'window', false);
    add('told again: still one placeholder, still one hold', {});
    for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) await p.env.dispatch('.session-popout-placeholder', type);
    add('drag events on the placeholder do not reach anything above it', {});
    for (const type of ['dragenter', 'drop']) await p.env.dispatch('.terminal-container', type);
    add('the same events on the container itself do', {});
    await p.env.click('.session-popout-show');
    add('Show window: focuses the window; the click goes no further', {});
    await p.env.click('.session-popout-back');
    add('Bring back: closes the window (answer true: nothing more); the click goes no further', {});
    await p.env.click('.session-popout-text');
    add('a click on the text is not stopped', {});
    w.openSessions.get('S1').session.sessionId = 'S1b';
    await p.env.click('.session-popout-show');
    add("the buttons read the session's id when clicked, not when built", {});
  });

SCENARIOS['focus-guard'] = (golden) =>
  run(golden, {}, async (p, add) => {
    const entry = p.makeEntry('S1');
    p.w.activePtyIds.add('S1');
    entry.terminal.textarea.focus();
    add('the terminal has the focus', {});
    await p.env.emit('onSessionOwnerChanged', 'S1', 'window', false);
    add("it moves to the placeholder's first button at once", {});
    entry.terminal.textarea.focus();
    add('showSession focuses the terminal: the guard sends it back to the button', {});
    await p.env.emit('onSessionOwnerChanged', 'S1', 'main', false);
    entry.terminal.textarea.focus();
    add('no longer a shadow: the terminal keeps the focus (the guard stays registered, idle)', {});
    await p.env.emit('onSessionOwnerChanged', 'S1', 'window', false);
    p.doc.getElementById('elsewhere').focus();
    await p.env.emit('onSessionOwnerChanged', 'S1', 'window', false);
    add('popped out again, the focus elsewhere: it stays elsewhere; the guard is not registered twice', {});
    entry.terminal.textarea.focus();
    add('the old guard works with the new placeholder', {});
  });

// ---- Owner changes ----

SCENARIOS['owner-window-unknown'] = (golden) =>
  runEach(golden, [
    [
      'known, no terminal',
      {},
      async (p, add) => {
        p.know('S1');
        await p.env.emit('onSessionOwnerChanged', 'S1', 'window', false);
        add('a terminal is made here, hidden, unfitted, then a shadow', {});
        const entry = p.w.openSessions.get('S1');
        entry.terminal.resize(100, 30);
        add('its first fit (a size change) says it is laid out, and lets go of the listener', {});
      },
    ],
    [
      'unknown',
      {},
      async (p, add) => {
        await p.env.emit('onSessionOwnerChanged', 'ZZ', 'window', false);
        add('a session no list knows: nothing is made', {});
        await p.env.emit('onSessionOwnerChanged', 'ZZ', 'main', false);
        add('and its return changes nothing', {});
      },
    ],
    [
      'no createTerminalEntry',
      { without: ['createTerminalEntry'] },
      async (p, add) => {
        p.know('S1');
        await p.env.emit('onSessionOwnerChanged', 'S1', 'window', false);
        add('without createTerminalEntry: nothing is made', {});
      },
    ],
    [
      'back to main',
      {},
      async (p, add) => {
        await popOut(p, 'S1');
        p.makeEntry('S2');
        await p.env.emit('onSessionOwnerChanged', 'S2', 'main', false);
        add('main for a terminal that is not a shadow: nothing', {});
        await p.env.emit('onSessionOwnerChanged', 'S1', 'main', false);
        add('main for a shadow: class off, gpu hold released, placeholder removed, answers again', {});
        await p.env.emit('onSessionOwnerChanged', 'S1', 'main', false);
        add('and again: nothing', {});
      },
    ],
    [
      'replaying',
      {},
      async (p, add) => {
        const entry = await popOut(p, 'S1');
        p.w.holdTerminalReplies(entry);
        await p.env.emit('onSessionOwnerChanged', 'S1', 'main', false);
        add('a terminal still reading a replay stays mute when its shadow goes', {});
      },
    ],
  ]);

SCENARIOS['process-exit-main'] = (golden) =>
  run(golden, {}, async (p, add) => {
    await popOut(p, 'S1');
    p.makeEntry('S2');
    await p.env.emit('onProcessExited', 'S2');
    add('a session that ended and is no shadow: nothing', {});
    await p.env.emit('onProcessExited', 'ZZ');
    add('an unknown one: nothing', {});
    await p.env.emit('onProcessExited', 'S1');
    add('a shadow: it is in no window now, its terminal shows how it ended', {});
  });

SCENARIOS['rekeys-remembered'] = (golden) =>
  run(golden, {}, async (p, add) => {
    await p.env.emit('onSessionDetected', 'old1', 'new1');
    await p.env.emit('onSessionForked', 'fork1', 'fork2');
    add("a session's new id (detected, forked) is remembered for a window that opens meanwhile", {});
    await p.env.emit('onSessionDetected', 'old1', 'new2');
    await p.env.emit('onSessionDetected', 'same', 'same');
    await p.env.emit('onSessionForked', '', 'x');
    add('a later change replaces the earlier one; a no-change and an empty id are ignored', {});
  });

// ---- Bring back ----

SCENARIOS['bring-back'] = (golden) =>
  runEach(golden, [
    [
      'window closes',
      {},
      async (p, add) => {
        await popOut(p, 'S1');
        p.config.closes = true;
        await p.w.bringBackSession('S1');
        add('the window was open: it closes, its owner change brings the session back (nothing more here)', {});
      },
    ],
    [
      'no window left',
      {},
      async (p, add) => {
        const entry = await popOut(p, 'S1');
        entry.element.__rect = { width: 800, height: 600 };
        p.config.closes = false;
        await p.w.bringBackSession('S1');
        add('no window to close and the session runs: reattached at once', {});
      },
    ],
    [
      'no window, not running',
      {},
      async (p, add) => {
        p.makeEntry('S1');
        p.config.closes = false;
        await p.w.bringBackSession('S1');
        add('no window and no session running: nothing', {});
      },
    ],
    [
      'close fails',
      {},
      async (p, add) => {
        p.makeEntry('S1');
        p.env.fake.setResult('closeSessionWindow', () => Promise.reject(new Error('ipc down')));
        await p.w.bringBackSession('S1');
        add('closing fails: said', {});
      },
    ],
    [
      'the button',
      {},
      async (p, add) => {
        const entry = await popOut(p, 'S1');
        entry.element.__rect = { width: 800, height: 600 };
        p.config.closes = false;
        await p.env.click('.session-popout-back');
        add("the placeholder's button does the same", {});
      },
    ],
  ]);

require('./session-window-host-scenarios-return');

module.exports = { SCENARIOS, GOLDENS, legacySessionWindowHost };
