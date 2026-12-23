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
const { loadSessionWindowPage } = require('./session-window-page');
const { runPage, legacyExists, GOLDENS } = require('./common');

/** Whether the legacy script is the one under test (phase A) or the module has replaced it (phase B). */
const legacySessionWindowHost = () => legacyExists('session-window-host.js');

/** @type {Record<string, (golden: typeof import('../index')) => Promise<object>>} */
const SCENARIOS = {};

/** The main window with both scripts. @param {typeof import('../index')} golden @param {import('./types').SessionWindowPageOptions} opts @param {import('./types').Body} body */
const run = (golden, opts, body) => runPage(golden, loadSessionWindowPage(golden, { host: true, ...opts }), body, '#terminals');

/** Several pages in one scenario: each `[label, opts, body]` runs on a page of its own; the steps carry the label. */
async function runEach(/** @type {typeof import('../index')} */ golden, /** @type {Array<[string, import('./types').SessionWindowPageOptions & { late?: import('./types').TileLayout[] }, import('./types').Body]>} */ list) {
  /** @type {import('./types').Step[]} */
  const steps = [];
  for (const [label, { late, ...opts }, body] of list) {
    // `late`: layouts the tile store gets once the page has loaded (the main window drops the window ones at load).
    const out = await run(golden, opts, late ? async (p, add) => { p.config.layouts = JSON.parse(JSON.stringify(late)); await body(p, add); } : body);
    for (const step of out.steps) steps.push({ ...step, step: `${label}: ${step.step}` });
  }
  return { steps };
}

const FUNCTIONS = [
  'sessionWindowsHere', 'runSessionWindowAction', 'popOutSession', 'showSessionWindow', 'bringBackSession', 'sessionWindowMenuItems',
  'popOutButton', 'buildPopOutPlaceholder', 'markPoppedOut', 'clearPoppedOut', 'terminalHere', 'markUnfitted', 'reattachHere',
  'graftSessionWindowLayout', 'showReturnedPanes', 'onSessionReturning', 'onSessionOwnerChangedHere', 'runForSessionWindow',
];
const typesOf = (/** @type {import('./types').SessionWindow} */ w) => FUNCTIONS.map(name => `${name}: ${w.eval(`typeof ${name}`)}`);

const leaf = (/** @type {string} */ id) => ({ session: id });
const split = (/** @type {import('./types').TileTree} */ a, /** @type {import('./types').TileTree} */ b) => ({ split: 'row', ratio: 0.5, a, b });
const PROJECT = { projectPath: '/demo/app', name: 'App' };

/** The items of a menu as data: label, icon and whether it has a click. @param {import('./types').MenuEntry[]} items */
const describe = items => items.map(i => ({ keys: Object.keys(i), label: i.label, icon: i.icon ?? null }));

/** A session of the main window that stands on another window: its entry is a shadow under its placeholder. @param {import('./types').SessionWindowPage} p @param {string} id @param {Partial<import('./types').WindowSession>} [extra] */
async function popOut(p, id, extra) {
  const entry = p.makeEntry(id, extra);
  p.w.activePtyIds.add(id);
  await p.env.emit('onSessionOwnerChanged', id, 'window', false);
  return entry;
}

// ---- Load and the gate ----

SCENARIOS['load-main'] = golden => run(golden, {
  keepLoad: true,
  layouts: [
    { id: 'w1', scope: 'window:S1', tree: leaf('S1') }, { id: 'm1', scope: 'main', tree: leaf('S2') }, { id: 'w2', scope: 'window:S5', tree: leaf('S5') },
  ],
}, async (p, add) => {
  add('loaded in the main window: the stale window layouts dropped once, then the listeners in order (the replay end is session-window.js\'s)', {
    listeners: p.listeners(), types: typesOf(p.w), gate: p.w.sessionWindowsHere(),
  });
});

SCENARIOS['gate'] = async golden => {
  /** @type {import('./types').Step[]} */
  const steps = [];
  const know = (/** @type {import('./types').SessionWindowPage} */ p) => { p.know('S1'); return p.w.sessionMap.get('S1'); };
  /** @type {Array<[string, import('./types').SessionWindowPageOptions]>} */
  const kinds = [['main window', {}], ['project window', { window: 'project' }], ['session window', { window: 'session', sessionId: 'S1' }]];
  for (const [label, opts] of kinds) {
    const out = await run(golden, { keepLoad: true, ...opts }, async (p, add) => {
      const session = know(p);
      add('gate and what hangs on it', {
        here: p.w.sessionWindowsHere(), listeners: p.listeners(), popOut: p.w.popOutSession('S1'), menu: describe(p.w.sessionWindowMenuItems(session)),
      });
    });
    steps.push(...out.steps.map(s => ({ ...s, step: `${label}: ${s.step}` })));
  }
  const out = await run(golden, {}, async (p, add) => {
    const session = know(p);
    p.w.api = {};
    add('an api with no openSessionWindow: closed', { here: p.w.sessionWindowsHere(), popOut: p.w.popOutSession('S1'), menu: describe(p.w.sessionWindowMenuItems(session)) });
    p.w.api = undefined;
    add('no api at all: closed', { here: p.w.sessionWindowsHere(), menu: describe(p.w.sessionWindowMenuItems(session)) });
  });
  steps.push(...out.steps.map(s => ({ ...s, step: `no api: ${s.step}` })));
  return { steps };
};

// ---- Open in new window, Show window, Bring back, the menu items ----

SCENARIOS['pop-out'] = golden => run(golden, {}, async (p, add) => {
  const { w } = p;
  p.know('S1');
  p.know('S2', { archived: 1 });
  p.makeEntry('S3');
  w.sessionMap.delete('S3');
  add('a known session moves to a window', { result: await p.call(ww => ww.popOutSession('S1')) });
  add('an archived one is refused', { result: await p.call(ww => ww.popOutSession('S2')) });
  add('an unknown one is refused', { result: await p.call(ww => ww.popOutSession('ZZ')) });
  add('a session only the open terminals know is found there', { result: await p.call(ww => ww.popOutSession('S3')) });
  p.env.fake.setResult('openSessionWindow', () => Promise.reject(new Error('no window')));
  add('the window cannot open: said, not thrown (the answer is still true)', { result: await p.call(ww => ww.popOutSession('S1')) });
  add('Show window asks main to bring the window forward', { result: await p.call(ww => { ww.showSessionWindow('S1'); return null; }) });
  p.env.fake.setResult('focusSessionWindow', () => Promise.reject(new Error('gone')));
  add('Show window that fails says so', { result: await p.call(ww => { ww.showSessionWindow('S1'); return null; }) });
});

SCENARIOS['menu-items'] = golden => run(golden, {}, async (p, add) => {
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
    archived: describe(w.sessionWindowMenuItems(archived)), noId: describe(w.sessionWindowMenuItems({})), none: describe(w.sessionWindowMenuItems(null)), undef: describe(w.sessionWindowMenuItems(undefined)),
  });
  w.ICONS.popOut = () => ''; // R23: the module holds ICONS; no icon is what its absence gave
  add('without ICONS the icon is empty', { menu: describe(w.sessionWindowMenuItems(normal)).map(i => i.icon) });
});

// ---- The shadow and its placeholder ----

SCENARIOS['placeholder'] = golden => run(golden, {}, async (p, add) => {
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
  add('the buttons read the session\'s id when clicked, not when built', {});
});

SCENARIOS['focus-guard'] = golden => run(golden, {}, async (p, add) => {
  const entry = p.makeEntry('S1');
  p.w.activePtyIds.add('S1');
  entry.terminal.textarea.focus();
  add('the terminal has the focus', {});
  await p.env.emit('onSessionOwnerChanged', 'S1', 'window', false);
  add('it moves to the placeholder\'s first button at once', {});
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

SCENARIOS['owner-window-unknown'] = golden => runEach(golden, [
  ['known, no terminal', {}, async (p, add) => {
    p.know('S1');
    await p.env.emit('onSessionOwnerChanged', 'S1', 'window', false);
    add('a terminal is made here, hidden, unfitted, then a shadow', {});
    const entry = p.w.openSessions.get('S1');
    entry.terminal.resize(100, 30);
    add('its first fit (a size change) says it is laid out, and lets go of the listener', {});
  }],
  ['unknown', {}, async (p, add) => {
    await p.env.emit('onSessionOwnerChanged', 'ZZ', 'window', false);
    add('a session no list knows: nothing is made', {});
    await p.env.emit('onSessionOwnerChanged', 'ZZ', 'main', false);
    add('and its return changes nothing', {});
  }],
  ['no createTerminalEntry', { without: ['createTerminalEntry'] }, async (p, add) => {
    p.know('S1');
    await p.env.emit('onSessionOwnerChanged', 'S1', 'window', false);
    add('without createTerminalEntry: nothing is made', {});
  }],
  ['back to main', {}, async (p, add) => {
    await popOut(p, 'S1');
    p.makeEntry('S2');
    await p.env.emit('onSessionOwnerChanged', 'S2', 'main', false);
    add('main for a terminal that is not a shadow: nothing', {});
    await p.env.emit('onSessionOwnerChanged', 'S1', 'main', false);
    add('main for a shadow: class off, gpu hold released, placeholder removed, answers again', {});
    await p.env.emit('onSessionOwnerChanged', 'S1', 'main', false);
    add('and again: nothing', {});
  }],
  ['replaying', {}, async (p, add) => {
    const entry = await popOut(p, 'S1');
    p.w.holdTerminalReplies(entry);
    await p.env.emit('onSessionOwnerChanged', 'S1', 'main', false);
    add('a terminal still reading a replay stays mute when its shadow goes', {});
  }],
]);

SCENARIOS['process-exit-main'] = golden => run(golden, {}, async (p, add) => {
  await popOut(p, 'S1');
  p.makeEntry('S2');
  await p.env.emit('onProcessExited', 'S2');
  add('a session that ended and is no shadow: nothing', {});
  await p.env.emit('onProcessExited', 'ZZ');
  add('an unknown one: nothing', {});
  await p.env.emit('onProcessExited', 'S1');
  add('a shadow: it is in no window now, its terminal shows how it ended', {});
});

SCENARIOS['rekeys-remembered'] = golden => run(golden, {}, async (p, add) => {
  await p.env.emit('onSessionDetected', 'old1', 'new1');
  await p.env.emit('onSessionForked', 'fork1', 'fork2');
  add('a session\'s new id (detected, forked) is remembered for a window that opens meanwhile', {});
  await p.env.emit('onSessionDetected', 'old1', 'new2');
  await p.env.emit('onSessionDetected', 'same', 'same');
  await p.env.emit('onSessionForked', '', 'x');
  add('a later change replaces the earlier one; a no-change and an empty id are ignored', {});
});

// ---- Bring back ----

SCENARIOS['bring-back'] = golden => runEach(golden, [
  ['window closes', {}, async (p, add) => {
    await popOut(p, 'S1');
    p.config.closes = true;
    await p.w.bringBackSession('S1');
    add('the window was open: it closes, its owner change brings the session back (nothing more here)', {});
  }],
  ['no window left', {}, async (p, add) => {
    const entry = await popOut(p, 'S1');
    entry.element.__rect = { width: 800, height: 600 };
    p.config.closes = false;
    await p.w.bringBackSession('S1');
    add('no window to close and the session runs: reattached at once', {});
  }],
  ['no window, not running', {}, async (p, add) => {
    p.makeEntry('S1');
    p.config.closes = false;
    await p.w.bringBackSession('S1');
    add('no window and no session running: nothing', {});
  }],
  ['close fails', {}, async (p, add) => {
    p.makeEntry('S1');
    p.env.fake.setResult('closeSessionWindow', () => Promise.reject(new Error('ipc down')));
    await p.w.bringBackSession('S1');
    add('closing fails: said', {});
  }],
  ['the button', {}, async (p, add) => {
    const entry = await popOut(p, 'S1');
    entry.element.__rect = { width: 800, height: 600 };
    p.config.closes = false;
    await p.env.click('.session-popout-back');
    add('the placeholder\'s button does the same', {});
  }],
]);

// ---- A closed window's panes come back ----

/** The window of S1 and S2 that closes, S1's shadow in the main window. @param {import('./types').TileLayout[]} [more] */
const returning = (more = []) => [{ id: 'w1', scope: 'window:W', tree: split(leaf('S1'), leaf('S2')) }, ...more];

SCENARIOS['returning-graft'] = golden => runEach(golden, [
  ['into a main layout', { late: returning([{ id: 'm1', scope: 'main', tree: split(leaf('S1'), leaf('S4')) }]) }, async (p, add) => {
    await popOut(p, 'S1');
    p.w.tileState.tree = p.config.layouts[1]?.tree ?? null;
    await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
    add('the window\'s panes replace the placeholder\'s leaf in the main layout (the window layout is gone); the layout drawn is refreshed; S1 is reattached', {});
  }],
  ['overview open', { late: returning([{ id: 'm1', scope: 'main', tree: split(leaf('S1'), leaf('S4')) }]) }, async (p, add) => {
    await popOut(p, 'S1');
    p.config.overviewOpen = true;
    p.w.tileState.tree = p.config.layouts[1]?.tree ?? null;
    await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
    add('the overview open: it is refreshed, not the layout', {});
  }],
  ['into the overview dock', { late: returning() }, async (p, add) => {
    await popOut(p, 'S1');
    p.config.dock = split(leaf('S1'), leaf('S6'));
    p.config.overviewOpen = true;
    await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
    add('no main layout has S1, the dock does: the panes graft into the dock, saved; the overview is refreshed', { dock: p.config.dock });
  }],
  ['as a new layout, shown alone', { late: returning() }, async (p, add) => {
    const entry = await popOut(p, 'S1');
    entry.element.classList.add('visible');
    p.w.activeSessionId = 'S1';
    await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
    add('nowhere to go: a layout of their own (main scope); S1 was shown alone: its layout is synced', {});
  }],
  ['as a new layout, hidden', { late: returning() }, async (p, add) => {
    const entry = await popOut(p, 'S1');
    p.w.activeSessionId = 'S1';
    entry.element.classList.remove('visible');
    await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
    add('the session in focus is not on screen: nothing to refresh', {});
  }],
  ['dock without the session', { late: returning() }, async (p, add) => {
    await popOut(p, 'S1');
    p.config.dock = split(leaf('S8'), leaf('S9'));
    await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
    add('a dock that has none of the window\'s sessions is left alone', { dock: p.config.dock });
  }],
  ['no window layout', { late: [{ id: 'm1', scope: 'main', tree: leaf('S1') }, { id: 'w9', scope: 'window:W', tree: leaf('S7') }] }, async (p, add) => {
    await popOut(p, 'S1');
    await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
    add('no window layout holds S1: nothing is grafted, S1 is reattached', {});
  }],
  ['no store', { without: ['tileStore'] }, async (p, add) => {
    await popOut(p, 'S1');
    await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
    add('without tileStore: only the reattach', {});
  }],
  ['no graftTile', { late: returning(), without: ['graftTile'] }, async (p, add) => {
    await popOut(p, 'S1');
    await p.env.emit('onSessionOwnerChanged', 'S1', 'returning', false);
    add('without graftTile: only the reattach', {});
  }],
]);

// ---- Reattaching a session that comes back ----

SCENARIOS['reattach'] = golden => runEach(golden, [
  ['laid out', {}, async (p, add) => {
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
  }],
  ['plain terminal', {}, async (p, add) => {
    const entry = await popOut(p, 'T1', { type: 'terminal', projectId: 'p2', trackId: 't3' });
    entry.element.__rect = { width: 10, height: 10 };
    await p.w.reattachHere('T1');
    add('a plain terminal: plain true and its type, project and track', {});
    const other = await popOut(p, 'T2', { type: 'terminal' });
    other.element.__rect = { width: 10, height: 10 };
    await p.w.reattachHere('T2');
    add('with no project or track: null for both', {});
  }],
  ['started again', {}, async (p, add) => {
    const entry = await popOut(p, 'S1');
    entry.element.__rect = { width: 800, height: 600 };
    p.config.openTerminal = () => Promise.resolve({ ok: true, reattached: false });
    await p.w.reattachHere('S1');
    add('it had ended and main started it again: no replay to wait for, no mcp, answers at once', {});
  }],
  ['hidden', {}, async (p, add) => {
    const entry = await popOut(p, 'S1');
    p.w.activePtyIds.add('S1');
    entry.terminal.cols = 90;
    entry.terminal.rows = 30;
    await p.w.reattachHere('S1');
    add('hidden (no box) but laid out before: the PTY is sized now, not fitted', {});
  }],
  ['never fitted', {}, async (p, add) => {
    p.know('S1');
    await p.env.emit('onSessionOwnerChanged', 'S1', 'window', false);
    await p.w.reattachHere('S1');
    add('a terminal made here and never fitted: no resize, waiting for its first fit', {});
    p.w.openSessions.get('S1').terminal.resize(100, 30);
    add('its first fit changes its size: laid out', {});
  }],
  ['never fitted but visible', {}, async (p, add) => {
    p.know('S1');
    await p.env.emit('onSessionOwnerChanged', 'S1', 'window', false);
    p.w.openSessions.get('S1').element.__rect = { width: 500, height: 400 };
    await p.w.reattachHere('S1');
    add('never fitted but on screen now: fitted and sized', {});
  }],
  ['fails', {}, async (p, add) => {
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
  }],
  ['twice at once', {}, async (p, add) => {
    await popOut(p, 'S1');
    /** @type {(v: import('./types').TerminalResult) => void} */
    let answer = () => {};
    p.config.openTerminal = () => new Promise(resolve => { answer = resolve; });
    const first = await p.start(w => w.reattachHere('S1'));
    const second = await p.start(w => w.reattachHere('S1'));
    add('the second call while one is under way does nothing', { first: p.outcome(first), second: p.outcome(second) });
    answer({ ok: true, reattached: true });
    await p.env.settle();
    add('the first finishes and lets the guard go', { first: p.outcome(first) });
  }],
  ['unknown', {}, async (p, add) => {
    add('a session nobody knows: nothing', { result: await p.call(w => w.reattachHere('ZZ')) });
  }],
  ['mcp off', {}, async (p, add) => {
    const entry = await popOut(p, 'S1');
    entry.element.__rect = { width: 800, height: 600 };
    p.config.openTerminal = () => Promise.resolve({ ok: true, reattached: true });
    await p.w.reattachHere('S1');
    add('no mcpActive in the answer: false', {});
  }],
  ['no setSessionMcpActive', { without: ['setSessionMcpActive'] }, async (p, add) => {
    const entry = await popOut(p, 'S1');
    entry.element.__rect = { width: 800, height: 600 };
    await p.w.reattachHere('S1');
    add('without it: skipped', {});
  }],
]);

// ---- A session window's starts ----

SCENARIOS['run-for-launch'] = golden => run(golden, {}, async (p, add) => {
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
  w.tileCurrentId = id => id; // R23: no re-key is what its absence gave
  await p.env.emit('onSessionWindowRun', 'launchNewSession', [PROJECT, null, {}], 'W3');
  add('without tileCurrentId the id as it is', {});
  w.launchNewSession = () => Promise.reject(new Error('could not start'));
  await p.env.emit('onSessionWindowRun', 'launchNewSession', [PROJECT], 'W4');
  add('a start that fails: said', {});
  w.launchNewSession = () => Promise.resolve(42);
  await p.env.emit('onSessionWindowRun', 'launchNewSession', [PROJECT], 'W5');
  add('an id that is not a string: nothing is moved', {});
});

SCENARIOS['run-for-terminal'] = golden => run(golden, {}, async (p, add) => {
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

SCENARIOS['listener-failures'] = golden => run(golden, {}, async (p, add) => {
  p.know('S1');
  p.w.createTerminalEntry = () => { throw new Error('no terminal'); };
  /** @type {string | null} */
  let thrown = null;
  try { await p.env.emit('onSessionOwnerChanged', 'S1', 'window', false); } catch (error) { thrown = String(error); }
  add('a synchronous failure in following an owner change is not caught: it comes out of the listener', { thrown });
  p.w.createTerminalEntry = session => p.makeEntry(session.sessionId);
  await popOut(p, 'S2');
  p.config.openTerminal = () => Promise.reject(new Error('ipc down'));
  await p.env.emit('onSessionOwnerChanged', 'S2', 'returning', false);
  add('a failure while it comes back (async): said, not thrown', {});
  p.w.launchNewSession = () => { throw new Error('no start'); };
  await p.env.emit('onSessionWindowRun', 'launchNewSession', [PROJECT], 'W1');
  add('a session window\'s start that throws: said with its name', {});
});

SCENARIOS['mark-unfitted'] = golden => run(golden, {}, async (p, add) => {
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

module.exports = { SCENARIOS, GOLDENS, legacySessionWindowHost };
