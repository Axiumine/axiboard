// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Session Overview page itself (session-overview.js; later the TypeScript
// modules that replace it): open, close and toggle with 0, 1, 3 and 12 sessions,
// statuses, selection by click and by keys, Maximize, paging, filters, sort,
// groups and collapsed groups, sizes, a project's scope, the refresh timer,
// showSession while open and the DOMContentLoaded wrapping, onAppRestored, a
// terminal arriving or a session closing while open, the card menus, the
// header's buttons, closed cards and the dock beside the cards. Driven through
// the page's globals and the page's own buttons (overview-page.js), so the same
// scenarios run before and after each conversion (test/overview-golden.test.js).
// Goldens: testing/golden/r18a/__goldens__/overview-*.json.
//
// ORDERING PITFALLS for the converter (what the legacy file does that a module
// must keep; found by reading it and grepping the renderer for who reads it):
//
// 1. showSession is wrapped ONCE, on DOMContentLoaded, by this file:
//    `const original = window.showSession; window.showSession = function showSessionOverOverview(...)`.
//    Callers look it up by bare name when they call, so they get the wrapper.
//    Nobody else wraps it in the main window. In a project window
//    project-window.js replaces showSession (and openSession, selectSession,
//    launchNewSession, openRawTerminalSession) with runInMainWindow at ITS
//    DOMContentLoaded, and in a session window session-window.js wraps it (and
//    replaces navigateSession, launchNewSession, openRawTerminalSession) at its
//    own; this file does nothing in either (sessionOverviewUnavailable reads
//    PROJECT_WINDOW / SESSION_WINDOW, consts of those two scripts, by bare name
//    when called: they do not exist when an islands bundle installs, so never
//    read them at install). Today this file's listener is registered after both
//    of theirs (tag order 238 vs 215/216); an island installs BEFORE them, so
//    its listener would run FIRST. It must still leave a project or session
//    window's showSession alone (it returns before wrapping), and in the main
//    window `window.showSession` must already be published when the listener
//    runs (terminal-manager's install comes before: keep that order in
//    islands/index.tsx). ovState.originalShowSession keeps the original for
//    openSessionNormally (`(ovState.originalShowSession || showSession)(id)`).
//    The tile-view.ts DOMContentLoaded (installTileHeaderButtons) and the
//    panel's (onPageReady: showOverviewSidebar on the Sessions tab) are
//    independent of it; sessions-tab.js's (buildSessionsBar) runs after all of
//    them and reads ensureOverviewPrefs, so ensureOverviewPrefs() at
//    DOMContentLoaded must still happen before it (it runs even where the page
//    is unavailable: it only reads the saved choices).
// 2. Top-level `if (typeof document !== 'undefined')` registrations: only that
//    one DOMContentLoaded listener ({ once: true }). Nothing else runs at load:
//    the prefs (overviewPrefs) and the lifecycle (overviewLifecycle) are made
//    at first use because session-overview-model.js comes after this file in
//    the page; with the model in an island it is already there, but keep them
//    lazy (ensureOverviewPrefs, `overviewLifecycle ||=`): a test and
//    sessions-tab.js rely on `overviewPrefs` being null until first use.
// 3. Globals other scripts READ: ovState (session-overview-closed.js,
//    -pan.js, views/overview/panel.ts and dock.ts read ovState.root, .cards,
//    .adopted, .maximized, .page and assign ovState.page / .results / .adopted),
//    ensureOverviewPrefs, overviewPrefsKey, overviewProjectScope,
//    sessionOverviewUnavailable, isSessionOverviewOpen, openSessionOverview,
//    closeSessionOverview, refreshSessionOverview, setOverviewPrefs,
//    overviewAppliedPrefs (sessions-tab.js, projects-view.js, app.js,
//    plans/controller.tsx, session-window-host.js, tile-view.ts), toggleSessionOverview
//    (grid-view.ts toggleGridView), reopenCoveredOverview (SettingsPanel.tsx,
//    task-manager/legacy.ts and controller.ts), onAppRestored (app.js),
//    overviewAdopt, fillOverviewCardHeader, overviewHeaderButton,
//    OV_WORKTREE_PATH (session-overview-closed.js, -groups.js), drawOverviewCards
//    (-pan.js wraps nothing but reads it), overviewCardMenuItems
//    (session-window-host.js, dock.ts), selectOverviewCard, overviewFocus,
//    toggleOverviewMaximize, scheduleOverviewRefresh (dock.ts), noteNewTerminals,
//    overviewFolderLabel, overviewFolderOf, overviewProjectOf, overviewSessions,
//    overviewContext?, overviewLastResults (panel.ts), mountSessionOverview and
//    unmountSessionOverview (-pan.js). Every name the file declares at top level
//    (also the consts OV_GAP, OV_GROUP_GAP, OV_REFRESH_MS, OV_MIN_CARD_HEIGHT,
//    OV_ICONS, and the lets overviewPrefs, overviewScope, ovScopes,
//    sessionOverviewReady, overviewLifecycle) is a page global: publishValue for
//    functions and consts, publishVariable for the lets that others read or
//    assign (tests read overviewPrefs, overviewScope and overviewLifecycle).
// 4. Globals this file ASSIGNS that live elsewhere: overviewSearch and
//    overviewLeftOut / overviewSearchKept (the panel's: setOverviewScope swaps
//    them; overviewSearch is an accessor on window since the panel is a module),
//    projectsChangedWhileAway (app.js's let; openSessionNormally sets it false),
//    window.showSession, gridCards entries (grid-view.ts's Map: set, delete),
//    projectsUi.selectedProjectId. It calls with typeof guards (so a missing
//    one is skipped, not an error): leaveTaskLogView, jsonlViewer, mountOverviewPan,
//    unmountOverviewPan, resetOverviewPan, mountOverviewDock, unmountOverviewDock,
//    pruneOverviewDock, drawOverviewDock, paintOverviewDock, overviewDockPaneOf,
//    overviewDockZoomedId, toggleOverviewDockZoom, overviewDockMenuItems,
//    overviewSplitMenuItems, dockInOverview, drawOverviewClosedCard,
//    pruneOverviewClosedCards, unmountOverviewClosedCards, overviewClosedCardOf,
//    focusOverviewClosedCard, overviewExpanded, decorateOverviewGroupHeader,
//    overviewLeaveOutItems, keepInOverviewSearch, refreshOverviewResults,
//    refreshOverviewPanel, refreshSessionsBar, showOverviewNewSession,
//    leaveProjectCards, showProjectHome, loadProjects, popOutSession,
//    sessionWindowMenuItems, sessionMenuItems, sessionHasCommandCatalog,
//    sessionCanImprove, openCtxMenu, activeTaskView, projectRootLabel,
//    projectForSession, rememberProjectSession, saveProjectsUi. Their order of
//    calls inside a render is part of the goldens (log).
// 5. Closing: the lifecycle ignores close() while mounting (hideAllViewers calls
//    closeSessionOverview('page') back); app.js, hideViewerPanels (plans-memory-
//    view), hideProjectChrome (projects-view) and showStatsPage reach it
//    through closeSessionOverview, Settings, Folder settings and the Task
//    Manager through reopenCoveredOverview. unmount order: listeners, timer,
//    observers, closed cards, pan, cards released (terminals back to
//    #terminals), dock, header hidden, root removed, scope reset.
const { loadOverviewPage, mouse, key, GOLDENS, legacyOverview } = require('./overview-page');

/** @typedef {Awaited<ReturnType<typeof loadOverviewPage>>} OverviewPage */ /** @type {Record<string, (golden: typeof import('../index')) => Promise<object>>} */
const SCENARIOS = {};

/**
 * Loads the page, runs `body(page, add)` (add(name, extra) takes a snapshot) and closes it.
 * @param {typeof import('../index')} golden
 * @param {import('./overview-page').OverviewPageOptions} opts
 * @param {(page: OverviewPage, add: (name: string, extra?: object) => void) => Promise<void>} body
 */
async function run(golden, opts, body) {
  const page = await loadOverviewPage(golden, opts);
  /** @type {object[]} */
  const steps = [];
  const add = (/** @type {string} */ name, /** @type {object} */ extra = {}) => { steps.push({ step: name, ...extra, ...page.snap() }); };
  try {
    await body(page, add);
  } finally {
    page.env.close();
  }
  return { steps };
}

/** Saved prefs under the page's key. @param {import('./types').OverviewSavedPrefs} prefs */
const saved = prefs => ({ 'overview.prefs.v1': JSON.stringify(prefs) });

const rect = (/** @type {number} */ width, /** @type {number} */ height) => () => ({ left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0 });

// ---- Open, close, toggle ----

SCENARIOS['load'] = golden => run(golden, { sessions: 2, keepLoad: true }, async (page, add) => {
  add('the page loaded: what the scripts called at load, and the Sessions tab\'s sidebar');
  add('the globals the other scripts use', {
    names: ['openSessionOverview', 'closeSessionOverview', 'toggleSessionOverview', 'refreshSessionOverview', 'isSessionOverviewOpen', 'setOverviewPrefs',
      'ensureOverviewPrefs', 'overviewPrefsKey', 'overviewProjectScope', 'overviewAppliedPrefs', 'overviewLastResults', 'reopenCoveredOverview',
      'onAppRestored', 'overviewAdopt', 'overviewFocus', 'selectOverviewCard', 'toggleOverviewMaximize', 'overviewCardMenuItems', 'fillOverviewCardHeader',
      'overviewHeaderButton', 'noteNewTerminals', 'scheduleOverviewRefresh', 'overviewFolderOf', 'overviewFolderLabel', 'overviewProjectOf',
      'overviewSessions', 'drawOverviewCards', 'turnOverviewPage', 'layoutSessionOverview', 'openSessionNormally', 'sessionOverviewUnavailable',
      'overviewOwnsSessionsTab', 'setOverviewScope', 'mountSessionOverview', 'unmountSessionOverview', 'onOverviewKeydown', 'navigateOverview',
      'cycleOverview', 'overviewMaximizedId', 'overviewHolderOf', 'overviewCurrentCard', 'overviewContext', 'renderSessionOverview',
      'drawOverviewHeader', 'overviewFilterChips', 'ensureOverviewGroup', 'toggleOverviewGroup', 'ensureOverviewCard', 'releaseOverviewCard',
      'buildOverviewCard', 'placeOverviewNode', 'mergeOverviewPrefs', 'OV_WORKTREE_PATH', 'OV_GAP', 'OV_GROUP_GAP', 'OV_REFRESH_MS',
      'OV_MIN_CARD_HEIGHT', 'OV_ICONS', 'ovState', 'ovScopes', 'overviewPrefs', 'overviewScope', 'overviewLifecycle', 'sessionOverviewReady']
      .map(name => `${name}: ${page.w.eval(`typeof ${name}`)}`),
    initial: page.w.eval('JSON.stringify({ prefs: overviewPrefs, scope: overviewScope, lifecycle: overviewLifecycle, ready: sessionOverviewReady, scopes: ovScopes })'),
  });
});

SCENARIOS['lifecycle-0'] = golden => run(golden, { sessions: 0, ready: true }, async (page, add) => {
  const { w, env } = page;
  add('loaded, nothing open');
  w.openSessionOverview();
  await env.settle();
  add('opened with no session');
  w.openSessionOverview();
  add('opened again: nothing changes');
  w.closeSessionOverview('page');
  add('closed by another page (the Sessions tab: covered)');
  w.reopenCoveredOverview();
  add('reopened as covered');
  w.closeSessionOverview('session');
  add('closed for a session');
  w.reopenCoveredOverview();
  add('nothing covered now');
  w.toggleSessionOverview();
  await env.settle();
  add('toggled on: the Sessions tab clicked, the page opens');
  w.toggleSessionOverview();
  await env.settle();
  add('toggled off with no session in focus: the Projects tab');
});

SCENARIOS['lifecycle-1'] = golden => run(golden, { sessions: 1, ready: true }, async (page, add) => {
  const { w, env, ids } = page;
  w.activeSessionId = ids[0];
  w.openSessionOverview();
  add('opened with the session in focus');
  await env.tick(20);
  add('a frame later: its card takes the focus');
  w.closeSessionOverview('page');
  add('closed by another page: terminal back in #terminals');
  w.openSessionOverview();
  await env.tick(20);
  add('opened again');
  w.closeSessionOverview('session');
  add('closed for a session');
  w.activeTab = 'projects';
  w.openSessionOverview();
  add('opened from the Projects tab');
  w.closeSessionOverview('page');
  add('closed from the Projects tab: not covered');
});

SCENARIOS['lifecycle-3'] = golden => run(golden, { sessions: 3, ready: true }, async (page, add) => {
  const { w, env, ids } = page;
  add('before');
  w.openSessionOverview();
  add('opened');
  w.activeSessionId = ids[1];
  w.toggleSessionOverview();
  await env.settle();
  add('toggled off with a session in focus: it opens in its project (Projects tab, session shown)');
  w.toggleSessionOverview();
  await env.settle();
  add('toggled on from the Projects tab');
  w.closeSessionOverview('page');
  w.closeSessionOverview('page');
  add('closed twice');
  w.refreshSessionOverview();
  add('refresh while closed does nothing');
  add('last results while closed', { results: w.overviewLastResults() });
});

SCENARIOS['lifecycle-12'] = golden => run(golden, { sessions: 12, ready: true }, async (page, add) => {
  const { w, env, ids } = page;
  w.activeSessionId = ids[7];
  w.openSessionOverview();
  add('opened with 12 sessions: 4 a page, the page of the session in focus');
  await env.tick(20);
  add('a frame later');
  w.closeSessionOverview('page');
  add('closed: every terminal back');
  w.activeSessionId = ids[0];
  w.openSessionOverview();
  add('opened again on the first page');
  w.closeSessionOverview('session');
});

// ---- Statuses ----

SCENARIOS['statuses'] = golden => run(golden, {
  sessions: 6, ready: true, state: i => { const /** @type {import('./types').SessionState[]} */ states = ['running', 'busy', 'attention', 'ready', 'stopped', 'closed']; return states[i] ?? 'closed'; },
  localStorage: saved({ includeClosed: true, layout: { mode: 'grid-down', cols: 3, rows: 2 } }),
}, async (page, add) => {
  const { w, env, ids } = page;
  w.openSessionOverview();
  add('running, busy, needs input, response ready, stopped (exit banner) and closed');
  add('the model counts', { results: w.overviewLastResults() });
  w.__setState(ids[0], 'stopped');
  w.refreshSessionOverview();
  add('the first one stopped');
  w.__setState(ids[4], 'busy');
  w.refreshSessionOverview({ resort: true });
  add('the stopped one runs again, re-sorted');
  for (const status of ['running', 'attention', 'stopped', 'all']) {
    w.setOverviewPrefs({ filters: { status } });
    await env.settle();
    add(`status filter ${status}`);
  }
  w.setOverviewPrefs({ includeClosed: false });
  add('closed sessions left out');
});

// ---- Selection ----

SCENARIOS['select-click'] = golden => run(golden, { sessions: 4, ready: true }, async (page, add) => {
  const { w, doc, env, ids, card } = page;
  w.openSessionOverview();
  page.snap();
  const header = (/** @type {string} */ id) => card(id).querySelector('.ov-card-header');
  mouse(header(ids[1]), 'mousedown', w);
  await env.settle();
  add('press on the header of card 2: it takes the session in focus');
  mouse(card(ids[2]).querySelector('.grid-card-footer'), 'mousedown', w);
  add('press on the footer of card 3');
  mouse(header(ids[3]), 'mousedown', w, { button: 2 });
  add('a right button press does nothing');
  mouse(card(ids[3]).querySelector('.ov-btn-max'), 'mousedown', w);
  add('a press on a button does nothing');
  const textarea = card(ids[0]).querySelector('.xterm-helper-textarea');
  textarea.focus();
  await env.settle();
  add('typing into the terminal of card 1 makes it the session in focus');
  mouse(header(ids[2]), 'dblclick', w);
  await env.settle();
  add('double click on the header of card 3 opens the session normally');
  w.openSessionOverview();
  w.activeSessionId = null;
  header(ids[1]).dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 12, clientY: 34 }));
  add('right click on a header: the card menu at the pointer');
  card(ids[1]).querySelector('.ov-btn-more').click();
  add('the card ⋯ opens the same menu under the button');
  card(ids[0]).querySelector('.grid-card-stop-btn').click();
  card(ids[0]).querySelector('.ov-btn-window').click();
  card(ids[3]).querySelector('.ov-btn-split').click();
  add('Stop and Open in new window (card 1), Split (card 4: docked)');
  card(ids[0]).querySelector('.grid-card-commands-btn').click();
  card(ids[1]).querySelector('.grid-card-improve-btn').click();
  add('Commands (card 1) and Improve prompt (card 2)');
  card(ids[0]).querySelector('.grid-card-commands-btn').click();
  add('Commands again');
  w.selectOverviewCard(ids[2], { focusTerminal: false });
  add('selected without the terminal');
  w.selectOverviewCard('nope');
  add('selecting an unknown session does nothing', { doc: !!doc });
});

/** A grid of cards at known places: `cols` columns (the page's getBoundingClientRect stand-in). */
function arrange(/** @type {OverviewPage} */ page, /** @type {number} */ cols) { page.geometry.cols = cols; }

SCENARIOS['select-keys'] = golden => run(golden, {
  sessions: 6, ready: true, state: () => 'running', localStorage: saved({ layout: { mode: 'grid-down', cols: 3, rows: 2 } }),
}, async (page, add) => {
  const { w, doc, env, ids } = page;
  arrange(page, 3);
  w.activeSessionId = ids[0];
  w.openSessionOverview();
  await env.tick(20);
  page.snap();
  const meta = { metaKey: true };
  const press = async (/** @type {string} */ name, /** @type {string} */ keyName, /** @type {KeyboardEventInit} */ mods, /** @type {EventTarget} */ target = doc.body) => {
    const event = key(target, keyName, w, mods);
    await env.settle();
    add(name, { defaultPrevented: event.defaultPrevented });
  };
  await press('Cmd+Right', 'ArrowRight', meta);
  await press('Cmd+Down', 'ArrowDown', meta);
  await press('Cmd+Left', 'ArrowLeft', meta);
  await press('Cmd+Up', 'ArrowUp', meta);
  await press('Cmd+Up at the top: nothing further', 'ArrowUp', meta);
  await press('Cmd+Shift+] cycles on', 'BracketRight', { ...meta, shiftKey: true, code: 'BracketRight' });
  await press('Cmd+Shift+] again', 'BracketRight', { ...meta, shiftKey: true, code: 'BracketRight' });
  await press('Cmd+Shift+[ cycles back', 'BracketLeft', { ...meta, shiftKey: true, code: 'BracketLeft' });
  await press('Ctrl+Right is not the Mac modifier', 'ArrowRight', { ctrlKey: true });
  await press('Cmd+Alt+Right is left alone', 'ArrowRight', { metaKey: true, altKey: true });
  await press('Arrow alone is left alone', 'ArrowRight', {});
  await press('Cmd+Right in a text field keeps its cursor', 'ArrowRight', meta, doc.getElementById('elsewhere'));
  await press('Cmd+Right in a terminal moves the cards', 'ArrowRight', meta, doc.querySelector('.ov-card .xterm-helper-textarea'));
  w.activeSessionId = null;
  w.document.activeElement?.blur?.();
  await press('Cmd+Right with no card in focus goes to the first', 'ArrowRight', meta);
  // The last card, then past the end with the keys.
  w.overviewFocus(ids[5]);
  await press('Cmd+Shift+] from the last card wraps to the first', 'BracketRight', { ...meta, shiftKey: true, code: 'BracketRight' });
  w.overviewFocus(ids[0]);
  await press('Cmd+Shift+[ from the first wraps to the last', 'BracketLeft', { ...meta, shiftKey: true, code: 'BracketLeft' });
  w.closeSessionOverview('page');
  await press('keys do nothing once the page is closed', 'ArrowRight', meta);
});

SCENARIOS['select-keys-pages'] = golden => run(golden, {
  sessions: 5, ready: true, state: () => 'running', localStorage: saved({ layout: { mode: 'grid-fit', cols: 2, rows: 2 } }),
}, async (page, add) => {
  const { w, doc, env, ids } = page;
  arrange(page, 2);
  w.activeSessionId = ids[3];
  w.openSessionOverview();
  await env.tick(20);
  add('opened on the page of card 4 (the last of page 1)');
  const meta = { metaKey: true };
  key(doc.body, 'ArrowRight', w, meta);
  await env.settle();
  add('Cmd+Right past the edge: the next page, its first card');
  key(doc.body, 'ArrowLeft', w, meta);
  await env.settle();
  add('Cmd+Left from the first card of page 2: the previous page, its last card');
  w.overviewFocus(ids[4]);
  add('overviewFocus turns to the page of a card');
  key(doc.body, 'ArrowDown', w, meta);
  await env.settle();
  add('Cmd+Down past the last page: nothing');
});

// ---- Maximize ----

SCENARIOS['maximize'] = golden => run(golden, { sessions: 4, ready: true, state: () => 'running' }, async (page, add) => {
  const { w, doc, env, ids, card } = page;
  w.openSessionOverview();
  page.snap();
  card(ids[1]).querySelector('.ov-btn-max').click();
  add('Maximize on card 2 (the button)');
  add('the page says which', { maximizedId: w.overviewMaximizedId() });
  card(ids[2]).querySelector('.ov-btn-max').click();
  add('Maximize on card 3 while card 2 is maximized');
  card(ids[2]).querySelector('.ov-btn-max').click();
  add('Maximize again restores');
  w.toggleOverviewMaximize(ids[0]);
  add('maximize by the function');
  // Esc: ignored in a terminal, in a text field and with a menu open; works from the body.
  const terminal = card(ids[0]).querySelector('.xterm-helper-textarea');
  const inTerminal = key(terminal, 'Escape', w);
  add('Esc in the terminal is the CLI\'s', { defaultPrevented: inTerminal.defaultPrevented });
  const inField = key(doc.getElementById('elsewhere'), 'Escape', w);
  add('Esc in a text field is its own', { defaultPrevented: inField.defaultPrevented });
  w.openCtxMenu = {};
  const withMenu = key(doc.body, 'Escape', w);
  add('Esc with a context menu open is the menu\'s', { defaultPrevented: withMenu.defaultPrevented });
  delete w.openCtxMenu;
  const keys = key(doc.body, 'ArrowRight', w, { metaKey: true });
  add('Cmd+Arrows do nothing while maximized', { defaultPrevented: keys.defaultPrevented });
  const esc = key(doc.body, 'Escape', w);
  await env.settle();
  add('Esc puts the card back', { defaultPrevented: esc.defaultPrevented });
  const none = key(doc.body, 'Escape', w);
  add('Esc with nothing maximized', { defaultPrevented: none.defaultPrevented });
  w.toggleOverviewMaximize(ids[3]);
  w.closeSessionOverview('page');
  add('closed while a card is maximized');
  w.toggleOverviewMaximize(ids[3]);
  add('maximize on a closed page does nothing');
  w.openSessionOverview();
  w.toggleOverviewMaximize('missing');
  add('maximize of an unknown session does nothing');
});

// ---- Paging ----

SCENARIOS['paging'] = golden => run(golden, {
  sessions: 12, ready: true, state: () => 'running', localStorage: saved({ layout: { mode: 'grid-fit', cols: 2, rows: 2 } }),
}, async (page, add) => {
  const { w, doc, env } = page;
  w.openSessionOverview();
  add('page 1 of 3');
  add('turn forward', { returned: w.turnOverviewPage(1) });
  add('turn forward again', { returned: w.turnOverviewPage(1) });
  add('past the last page', { returned: w.turnOverviewPage(1) });
  add('turn back', { returned: w.turnOverviewPage(-1) });
  doc.querySelector('.ov-pager-prev').click();
  add('the pager\'s previous button');
  doc.querySelector('.ov-pager-prev').click();
  add('the pager\'s previous button at the first page');
  doc.querySelector('.ov-pager-next').click();
  add('the pager\'s next button');
  w.setOverviewPrefs({ layout: { cols: 3, rows: 2 } });
  await env.settle();
  add('3 x 2: two pages');
  w.setOverviewPrefs({ layout: { mode: 'grid-down' } });
  add('another layout: no pager, page 0');
  w.setOverviewPrefs({ layout: { mode: 'grid-fit', cols: 8, rows: 6 } });
  add('everything on one page');
});

// ---- Filters, sort and groups ----

SCENARIOS['prefs-filters'] = golden => run(golden, { sessions: 6, ready: true }, async (page, add) => {
  const { w, doc, env } = page;
  w.openSessionOverview();
  add('no filter');
  const set = async (/** @type {string} */ name, /** @type {import('./types').OverviewSavedPrefs} */ patch) => { w.setOverviewPrefs(patch); await env.settle(); add(name); };
  await set('status: running', { filters: { status: 'running' } });
  await set('pinned: pinned', { filters: { pinned: 'pinned' } });
  await set('status and pinned: nothing matches', { filters: { status: 'attention', pinned: 'pinned' } });
  await set('a CLI: Codex', { filters: { status: 'all', pinned: 'all', clis: ['codex'] } });
  await set('two CLIs', { filters: { clis: ['claude', 'codex'] } });
  await set('a period', { filters: { clis: [], period: 'day' } });
  await set('a folder', { filters: { period: 'any', place: { kind: 'folder', path: '/demo/alpha' } } });
  await set('a project', { filters: { place: { kind: 'project', id: 'p2' } } });
  doc.querySelector('.ov-filter-chip-clear').click();
  await env.settle();
  add('a chip\'s × removes its filter');
  await set('include closed', { includeClosed: true });
  await set('show archived', { showArchived: true });
  await set('everything cleared', { includeClosed: false, showArchived: false, filters: { status: 'all', pinned: 'all', clis: [], period: 'any', place: null } });
  await set('an unknown value is normalized', { filters: { status: 'weird' }, layout: { mode: 'nope', cols: 99 } });
});

SCENARIOS['prefs-sort-group'] = golden => run(golden, { sessions: 6, ready: true }, async (page, add) => {
  const { w, doc, env } = page;
  w.openSessionOverview();
  const set = async (/** @type {string} */ name, /** @type {import('./types').OverviewSavedPrefs} */ patch) => { w.setOverviewPrefs(patch); await env.settle(); add(name); };
  for (const by of ['name', 'status', 'priority', 'activity']) await set(`sort by ${by}`, { sort: { by } });
  await set('sort direction', { sort: { dir: 'asc' } });
  for (const by of ['folder', 'project', 'cli', 'status', 'pinned', 'period', 'launcher']) await set(`group by ${by}`, { group: { by } });
  await set('group by folder again', { group: { by: 'folder' } });
  const header = doc.querySelector('.ov-group-header');
  header.click();
  await env.settle();
  add('a group header\'s click collapses it');
  header.click();
  await env.settle();
  add('and expands it');
  await set('collapsed by prefs', { group: { collapsed: ['/demo/alpha', '/demo/beta'] } });
  await set('carousels, across', { group: { display: 'carousels', axis: 'across', fit: false, collapsed: [] } });
  await set('carousels, down, fit', { group: { axis: 'down', fit: true } });
  await set('sections again', { group: { display: 'sections', by: 'none' } });
  w.toggleOverviewGroup('__all__');
  await env.settle();
  add('toggling the one group of no grouping');
});

SCENARIOS['prefs-focus-kept'] = golden => run(golden, { sessions: 4, ready: true, state: () => 'running' }, async (page, add) => {
  const { w, env, ids, card } = page;
  w.openSessionOverview();
  const textarea = () => card(ids[1]).querySelector('.xterm-helper-textarea');
  textarea().focus();
  add('the terminal of card 2 has the keys');
  w.setOverviewPrefs({ sort: { by: 'name', dir: 'asc' } });
  await env.settle();
  add('a re-sort moves the cards: the keys stay with the terminal');
  w.setOverviewPrefs({ group: { by: 'folder' } });
  await env.settle();
  add('a regrouping moves the card to another group');
});

// ---- Layout ----

SCENARIOS['layout'] = golden => run(golden, { sessions: 6, ready: true, state: () => 'running' }, async (page, add) => {
  const { w, doc, env } = page;
  w.openSessionOverview();
  const cards = () => doc.querySelector('.ov-cards');
  add('no size yet (jsdom): the layout does nothing', { vars: cards().getAttribute('style') });
  page.geometry.width = 1000;
  page.geometry.height = 800;
  w.layoutSessionOverview();
  add('laid out for 1000 x 800 (Grid fit 2 x 2)', { vars: cards().getAttribute('style') });
  for (const mode of ['grid-down', 'grid-across', 'rows', 'columns', 'grid-fit']) {
    w.setOverviewPrefs({ layout: { mode } });
    await env.settle();
    add(`layout ${mode}`, { vars: cards().getAttribute('style') });
  }
  w.setOverviewPrefs({ group: { by: 'folder' } });
  add('Grid (fit), grouped: rows share what the headers leave', { vars: cards().getAttribute('style') });
  w.setOverviewPrefs({ group: { collapsed: ['/demo/alpha'] } });
  add('with a collapsed group', { vars: cards().getAttribute('style') });
  w.setOverviewPrefs({ layout: { mode: 'grid-across' } });
  add('grouped, across', { vars: cards().getAttribute('style') });
  w.setOverviewPrefs({ group: { display: 'carousels' } });
  add('carousels keep the card size', { vars: cards().getAttribute('style') });
  w.setOverviewPrefs({ layout: { mode: 'grid-fit', cols: 3, rows: 3, cardWidth: 400, cardHeight: 300 }, group: { by: 'none', display: 'sections' } });
  page.geometry.height = 150;
  w.layoutSessionOverview();
  add('a card is never shorter than 120', { vars: cards().getAttribute('style') });
  page.geometry.width = 0;
  w.layoutSessionOverview();
  add('no width: left as it was', { vars: cards().getAttribute('style') });
  // The resize observer: the cards' area (layout) and a card's terminal (fit).
  const observer = env.observers.filter(o => o.type === 'ResizeObserver').pop();
  page.geometry.width = 700;
  page.geometry.height = 600;
  observer?.observer.callback([{ target: cards(), contentRect: { width: 700, height: 600 } }]);
  add('the resize observer reports the cards\' area', { vars: cards().getAttribute('style') });
  const container = doc.querySelector('.ov-card .terminal-container');
  observer?.observer.callback([{ target: container, contentRect: { width: 300, height: 200 } }]);
  add('and a terminal that has a size: fitAndScroll');
  observer?.observer.callback([{ target: container, contentRect: { width: 0, height: 0 } }]);
  add('a terminal with no size: nothing');
});

// ---- A project's scope ----

SCENARIOS['project-scope'] = golden => run(golden, { sessions: 6, ready: true, state: () => 'running' }, async (page, add) => {
  const { w, doc, env, ids, card } = page;
  // Two sessions are in /demo/alpha (project p1), one in /demo/beta (p2); the rest elsewhere or in a worktree of alpha.
  w.leaveProjectCards = (/** @type {string} */ projectId, /** @type {string} */ id) => page.log.push(`leaveProjectCards ${projectId} ${id ? id.split('-')[0] : id}`);
  w.activeSessionId = ids[0];
  w.openSessionOverview({ projectId: 'p1' });
  await env.tick(20);
  add('a project\'s Cards (p1): its sessions only, under its header');
  w.openSessionOverview({ projectId: 'p1' });
  add('opened again: nothing changes');
  w.setOverviewPrefs({ group: { by: 'folder' }, filters: { place: { kind: 'folder', path: '/demo/beta' } } });
  await env.settle();
  add('a project\'s prefs have no project filter or grouping; a folder of another project filters nothing');
  card(ids[2]).querySelector('.ov-card-header').dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
  add('selecting a card remembers it for the project');
  add('the card menu in a project', { menu: w.overviewCardMenuItems(w.sessionMap.get(ids[0])).map(i => (i.sep ? '-' : i.label)) });
  w.setOverviewPrefs({ group: { by: 'none' } });
  w.showSession(ids[2]);
  add('showSession of a session with a card here focuses it');
  w.showSession(ids[1]);
  await env.settle();
  add('showSession of a session with no card here: back to the tab\'s Split');
  w.openSessionNormally(ids[0]);
  add('openSessionNormally in a project');
  w.openSessionOverview({ projectId: 'p2' });
  await env.settle();
  add('another project: the page closes and opens for p2, the search is its own');
  w.openSessionOverview();
  await env.settle();
  add('every session\'s page: the project\'s scope is closed first');
  w.closeSessionOverview('page');
  add('closed');
  add('the scope is back to every session', { scope: w.eval('overviewScope'), key: w.eval('ovScopes.key'), stored: env.localStorage.getItem('overview.prefs.project.v1') });
  w.setOverviewSearch({ query: 'one', ids: new w.Set([ids[0]]) });
  w.openSessionOverview({ projectId: 'p1' });
  add('the page\'s search waits while a project\'s page is open', { search: w.eval('overviewSearch')?.query ?? null });
  w.setOverviewSearch({ query: 'two', ids: new w.Set([ids[1]]) });
  w.closeSessionOverview('page');
  add('and comes back when it closes', { search: w.eval('overviewSearch')?.query ?? null, doc: !!doc });
});

// ---- The refresh timer ----

SCENARIOS['refresh-timer'] = golden => run(golden, { sessions: 3, ready: true, state: () => 'running' }, async (page, add) => {
  const { w, env, ids } = page;
  w.openSessionOverview();
  add('opened: a 30 s timer runs');
  await env.tick(29000);
  add('29 s: nothing yet');
  w.sessionMap.get(ids[0]).name = 'Renamed';
  w.__setState(ids[1], 'busy');
  await env.tick(1000);
  add('30 s: the cards are drawn again with what changed');
  await env.tick(30000);
  add('60 s');
  w.closeSessionOverview('page');
  await env.tick(90000);
  add('closed: the timer is gone');
});

// ---- showSession while open, and the DOMContentLoaded wrapping ----

SCENARIOS['show-session'] = golden => run(golden, { sessions: 4, ready: true, state: () => 'running' }, async (page, add) => {
  const { w, env, ids } = page;
  const wrapped = w.showSession;
  add('the page loaded: showSession is the Overview\'s wrapper', { replaced: String(wrapped.name) });
  w.openSessionOverview();
  page.snap();
  w.projectsUi.selectedProjectId = null;
  w.showSession(ids[1]);
  await env.settle();
  add('showSession while open: the session opens normally (Projects tab, then the original showSession)');
  w.openSessionOverview();
  page.snap();
  w.overviewAdopt(ids[2]);
  w.showSession(ids[2]);
  add('an adopted session stays on the page');
  w.showSession(ids[2]);
  await env.settle();
  add('adopted once: the next one leaves');
  w.openSessionOverview();
  page.snap();
  const entry = w.openSessions.get(ids[3]);
  w.pendingSessions.set(ids[3], { restored: false });
  w.eval('ovState').bornHere.add(entry);
  w.showSession(ids[3]);
  add('a session just started here stays on the page');
  w.closeSessionOverview('page');
  w.activeTab = 'sessions';
  w.showSession(ids[0]);
  await env.settle();
  add('page covered on the Sessions tab: a session shown from elsewhere opens normally');
  w.activeTab = 'projects';
  w.showSession(ids[0]);
  add('on the Projects tab: the original');
  w.showSession(null);
  add('showSession with no session on the Projects tab');
  w.projectsUi.selectedProjectId = 'p1';
  w.projectsUi.remembered.set('p1', ids[0]);
  w.activeTab = 'sessions';
  w.openSessionOverview();
  page.snap();
  w.projectsChangedWhileAway = true;
  w.openSessionNormally(ids[1]);
  await env.settle();
  add('openSessionNormally: the project is selected and remembers the session, the tab catches up on what it missed', { away: w.projectsChangedWhileAway });
  w.activeTab = 'sessions';
  w.openSessionOverview();
  page.snap();
  w.projectsUi.selectedProjectId = 'p2';
  w.projectsUi.remembered.set('p2', ids[2]);
  w.openSessionNormally(ids[3]);
  await env.settle();
  add('the Projects tab shows another session on its way: only the one asked for is shown');
  w.activeTab = 'sessions';
  w.openSessionOverview();
  page.snap();
  w.openSessionNormally('unknown-session');
  add('an unknown session');
  w.activeTab = 'sessions';
  w.openSessionOverview();
  page.snap();
  w.openSessionNormally(null);
  add('no session: the Projects tab');
  w.activeTab = 'projects';
  w.openSessionOverview();
  page.snap();
  w.openSessionNormally(null);
  add('no session, already on the Projects tab: showProjectHome');
});

SCENARIOS['windows'] = async golden => {
  const /** @type {object[]} */ steps = [];
  const /** @type {('project' | 'session')[]} */ kinds = ['project', 'session'];
  for (const kind of kinds) {
    const page = await loadOverviewPage(golden, { sessions: 2, window: kind, ready: false, keepLoad: true });
    try {
      const { w, env, ids } = page;
      const add = (/** @type {string} */ name, /** @type {object} */ extra = {}) => steps.push({ step: `${kind} window: ${name}`, ...extra, ...page.snap() });
      add('loaded: showSession is not replaced', { replaced: String(w.showSession.name) });
      w.openSessionOverview();
      add('openSessionOverview does nothing');
      w.toggleSessionOverview();
      await env.settle();
      add('toggleSessionOverview does nothing');
      w.onAppRestored();
      add('onAppRestored does nothing', { ready: w.eval('sessionOverviewReady') });
      add('unavailable', { unavailable: w.sessionOverviewUnavailable(), owns: w.overviewOwnsSessionsTab() });
      w.showSession(ids[0]);
      add('showSession goes straight through');
      add('prefs are still read at load', { prefs: w.eval('overviewPrefs') !== null });
    } finally {
      page.env.close();
    }
  }
  return { steps };
};

// ---- onAppRestored ----

SCENARIOS['app-restored'] = golden => run(golden, { sessions: 3, ready: false, state: () => 'running' }, async (page, add) => {
  const { w, env, ids } = page;
  add('loaded, the start is not over');
  w.activeTab = 'sessions';
  w.openSessionOverview();
  add('opened before the start is over (the tab would not)', { ready: w.eval('sessionOverviewReady'), owns: w.overviewOwnsSessionsTab() });
  w.closeSessionOverview('session');
  w.onAppRestored();
  await env.settle();
  add('onAppRestored on the Sessions tab opens the page');
  w.closeSessionOverview('session');
  w.activeTab = 'projects';
  w.onAppRestored();
  add('on the Projects tab it only marks the start as over');
  w.activeTab = 'sessions';
  w.activeTaskView = { id: 'task' };
  w.onAppRestored();
  add('a task\'s log on screen: the page stays closed');
  delete w.activeTaskView;
  w.activeSessionId = 'S9-0000-aaaa-bbbb';
  w.onAppRestored();
  await env.settle();
  add('the active session is still resuming: adopted, and its showSession stays on the page', { adopted: [...w.eval('ovState').adopted] });
  w.closeSessionOverview('session');
  w.activeSessionId = ids[0];
  w.onAppRestored();
  add('the active session is open: not adopted');
  w.closeSessionOverview('page');
  add('covered');
  add('owns the tab', { owns: w.overviewOwnsSessionsTab() });
  w.activeTaskView = { id: 'task' };
  add('reopen while a task\'s log is on screen', { reopened: w.reopenCoveredOverview() });
});

// ---- Terminals and sessions coming and going ----

SCENARIOS['new-terminal'] = golden => run(golden, { sessions: 3, ready: true, state: () => 'running' }, async (page, add) => {
  const { w, env, doc } = page;
  w.openSessionOverview();
  page.snap();
  // A session launched now: pending, no PTY yet; its terminal is added to #terminals.
  const id = 'N1-0000-aaaa-bbbb';
  const session = w.__makeSession(20, { sessionId: id, name: 'Just started', modified: new Date(Date.UTC(2025, 11, 1)).toISOString() });
  w.pendingSessions.set(id, { restored: false });
  w.__openTerminal(id, session);
  w.activePtyIds.add(id);
  w.__syncFolders();
  await env.settle();
  add('a new terminal while open: its card is on top');
  w.showSession(id);
  add('showSession of it stays on the page');
  // A restored one: pending and restored: not new.
  const old = 'N2-0000-aaaa-bbbb';
  w.pendingSessions.set(old, { restored: true });
  w.__openTerminal(old, w.__makeSession(21, { sessionId: old, name: 'Restored', modified: new Date(Date.UTC(2025, 11, 2)).toISOString() }));
  w.activePtyIds.add(old);
  w.__syncFolders();
  await env.settle();
  add('a restored terminal: not new, in the sort\'s place');
  // One with a PTY already (resumed).
  const resumed = 'N3-0000-aaaa-bbbb';
  w.pendingSessions.set(resumed, { restored: false });
  w.activePtyIds.add(resumed);
  w.__openTerminal(resumed, w.__makeSession(22, { sessionId: resumed, name: 'Resumed', modified: new Date(Date.UTC(2025, 11, 3)).toISOString() }));
  w.__syncFolders();
  await env.settle();
  add('a terminal whose PTY is running already: not new');
  // A node that is no terminal.
  doc.getElementById('terminals').appendChild(doc.createElement('div'));
  await env.settle();
  add('another kind of node: no render');
  // While searching: a new session joins the results.
  w.setOverviewSearch({ query: 'find', ids: new w.Set([w.__makeSession(0).sessionId]) });
  await env.settle();
  const fresh = 'N4-0000-aaaa-bbbb';
  w.pendingSessions.set(fresh, { restored: false });
  w.__openTerminal(fresh, w.__makeSession(23, { sessionId: fresh, name: 'Started during a search', modified: new Date(Date.UTC(2025, 11, 4)).toISOString() }));
  w.__syncFolders();
  await env.settle(); w.showSession(fresh); await env.settle(); // shown, as a launch from the page is once its terminal is open
  add('started during a search: it joins the results', { search: [...(w.eval('overviewSearch')?.ids ?? [])].sort() });
});

SCENARIOS['session-closed'] = golden => run(golden, { sessions: 4, ready: true, state: () => 'running' }, async (page, add) => {
  const { w, env, ids, card } = page;
  w.openSessionOverview();
  w.toggleOverviewMaximize(ids[1]);
  page.snap();
  // destroySession: the card goes with the session, then the app forgets it.
  const gone = card(ids[1]);
  w.gridCards.delete(ids[1]);
  w.openSessions.get(ids[1]).element.remove();
  w.openSessions.delete(ids[1]);
  w.activePtyIds.delete(ids[1]);
  gone.remove();
  await env.settle();
  await env.tick(20);
  add('a maximized session closes: its card leaves, the page is drawn again');
  // The process exited: the terminal stays with its banner, no longer running.
  w.__setState(ids[2], 'stopped');
  w.refreshSessionOverview();
  add('a session that exited keeps its card, no longer running');
  // The session ends and its terminal is removed from the page only.
  w.openSessions.get(ids[3]).element.remove();
  w.openSessions.delete(ids[3]);
  w.activePtyIds.delete(ids[3]);
  w.refreshSessionOverview();
  add('a terminal gone from its card: no card for the session any more');
  w.openSessions.clear();
  w.refreshSessionOverview();
  add('no open session left');
});

SCENARIOS['rekey'] = golden => run(golden, { sessions: 3, ready: true, state: () => 'running' }, async (page, add) => {
  const { w, env, ids, card } = page;
  w.openSessionOverview();
  w.activeSessionId = ids[0];
  w.toggleOverviewMaximize(ids[0]);
  page.snap();
  // Codex's real id arrives: the entry keeps its terminal and card under the new id.
  const entry = w.openSessions.get(ids[0]);
  const realId = 'R1-0000-aaaa-bbbb';
  const session = { ...entry.session, sessionId: realId };
  entry.session = session;
  w.openSessions.delete(ids[0]);
  w.openSessions.set(realId, entry);
  w.sessionMap.delete(ids[0]);
  w.sessionMap.set(realId, session);
  w.activePtyIds.delete(ids[0]);
  w.activePtyIds.add(realId);
  w.activeSessionId = realId;
  w.__syncFolders();
  w.refreshSessionOverview();
  add('a session re-keyed: its card keeps its entry under the new id', { oldCard: !!card(ids[0]), newCard: !!card(realId) });
  add('the maximized entry is the same', { maximizedId: w.overviewMaximizedId() });
  w.selectOverviewCard(realId);
  add('selecting it by the new id');
  env.fake.emit('onSessionDetected', ids[1], 'R2-0000-aaaa-bbbb');
  await env.settle();
  add('the window.api re-key event reaches the listeners of the family');
});

// ---- Menus and header buttons ----

SCENARIOS['card-menu'] = golden => run(golden, { sessions: 3, ready: true, state: () => 'running' }, async (page, add) => {
  const { w, env, ids } = page;
  const labels = (/** @type {import('./types').MenuItem[]} */ items) => items.map(i => (i.sep ? '-' : i.label));
  w.openSessionOverview();
  const session = w.sessionMap.get(ids[0]);
  add('the menu of a card', { labels: labels(w.overviewCardMenuItems(session)) });
  add('no session', { labels: labels(w.overviewCardMenuItems(null)), none: labels(w.overviewCardMenuItems({})) });
  w.setOverviewSearch({ query: 'x', ids: new w.Set([ids[0], ids[1]]) });
  await env.settle();
  add('during a search: Leave out of this search', { labels: labels(w.overviewCardMenuItems(session)) });
  const items = w.overviewCardMenuItems(session);
  items[0]?.onClick();
  await env.settle();
  add('Open in project');
  w.openSessionOverview();
  page.snap();
  w.overviewCardMenuItems(session).find(i => i.label === 'Maximize')?.onClick();
  add('Maximize from the menu');
  w.overviewCardMenuItems(session).find(i => i.label === 'Leave out of this search')?.onClick();
  await env.settle();
  add('Leave out of this search from the menu');
  w.overviewCardMenuItems(session).find(i => i.label === 'Open in new window')?.onClick();
  add('Open in new window (the session windows\' item)');
  w.dockInOverview(ids[2]);
  add('a docked session\'s menu', { labels: labels(w.overviewCardMenuItems(w.sessionMap.get(ids[2]))) });
});

SCENARIOS['header'] = golden => run(golden, { sessions: 3, ready: true, state: () => 'running' }, async (page, add) => {
  const { w, doc, env } = page;
  w.openSessionOverview();
  add('the header: title, count, chips, pager, New session and the hand tool');
  doc.querySelector('.ov-new-btn').click();
  await env.settle();
  add('+ New session opens the panel\'s menu under the button');
  doc.querySelector('.ov-pan-btn').click();
  add('the hand tool on');
  doc.querySelector('.ov-pan-btn').click();
  add('the hand tool off');
  w.setOverviewPrefs({ filters: { status: 'running', clis: ['claude', 'codex'] } });
  add('two filters: two chips');
  w.setOverviewPrefs({ filters: { status: 'all', clis: [] } });
  add('no chips');
  w.setOverviewPrefs({ layout: { mode: 'grid-down' } });
  add('a new layout: the hand tool is reset');
  add('the saved choices', { filtersActive: w.overviewFiltersActive(w.overviewAppliedPrefs()) });
});

// ---- Closed cards, search, dock ----

SCENARIOS['closed-cards'] = golden => run(golden, {
  sessions: 9, ready: true, visibleCount: 2, state: i => (i < 2 ? 'running' : 'closed'),
  localStorage: saved({ includeClosed: true, layout: { mode: 'grid-down' } }),
  results: { getSessionPreviews: () => Promise.resolve({}) },
}, async (page, add) => {
  const { w, env, ids } = page;
  w.openSessionOverview();
  add('live cards and closed ones, with "+ N older"');
  const older = w.document.querySelector('.ov-older-card');
  if (older) older.click();
  await env.settle();
  add('"+ N older" shows them all');
  w.overviewFocus(ids[5]);
  add('overviewFocus of a closed session takes its card');
  const closed = w.document.querySelector('.ov-card.closed');
  closed.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await env.settle();
  add('Enter on a closed card resumes it (adopted)');
  w.openSessions.set('x', null);
  w.openSessions.delete('x');
  w.setOverviewPrefs({ includeClosed: false });
  add('closed cards off');
  w.setOverviewSearch({ query: 'sess', ids: new w.Set([ids[0], ids[6]]) });
  await env.settle();
  add('a search lists closed ones too');
  w.setOverviewSearch({ query: 'nothing', ids: new w.Set() });
  await env.settle();
  add('a search with no result');
});

SCENARIOS['dock-beside'] = golden => run(golden, { sessions: 4, ready: true, state: () => 'running' }, async (page, add) => {
  const { w, env, ids, card } = page;
  w.openSessionOverview();
  page.snap();
  card(ids[0]).querySelector('.ov-btn-split').click();
  await env.settle();
  add('a card\'s Split docks it beside the cards: the header counts it too');
  w.activeSessionId = null;
  w.overviewFocus(ids[0]);
  add('overviewFocus of a docked session focuses its pane');
  w.toggleOverviewMaximize(ids[0]);
  add('Maximize on the docked pane');
  const esc = key(w.document.body, 'Escape', w);
  add('Esc puts it back', { defaultPrevented: esc.defaultPrevented });
  w.toggleOverviewMaximize(ids[1]);
  add('Maximize on a card beside the dock');
  w.toggleOverviewMaximize(ids[1]);
  w.closeSessionOverview('page');
  add('closed with a dock: every terminal back');
  w.openSessionOverview();
  add('opened again: the dock is saved');
  w.__setState(ids[0], 'stopped');
  w.openSessions.get(ids[0]).element.remove();
  w.openSessions.delete(ids[0]);
  w.refreshSessionOverview();
  add('a docked session that closed leaves the dock');
});

// ---- Saved choices ----

SCENARIOS['saved-prefs'] = async golden => {
  /** @type {object[]} */
  const steps = [];
  /** @type {Record<string, Record<string, string>>} */
  const cases = {
    'saved layout, group and filters': saved({
      layout: { mode: 'rows', cols: 3, rows: 1, cardWidth: 400, cardHeight: 300 },
      group: { by: 'project', collapsed: ['p1'] }, filters: { status: 'running' }, sort: { by: 'name', dir: 'asc' },
    }),
    'junk in the saved choices': { 'overview.prefs.v1': '{not json' },
    'the old Sessions tab\'s choices carried over': { 'sessions.status': 'running', 'sessions.pinned': 'pinned', 'sessions.order': 'priority', 'sessions.groupByFolders': 'true' },
    'a project\'s own choices are separate': { 'overview.prefs.project.v1': JSON.stringify({ layout: { mode: 'columns' }, group: { by: 'project' }, filters: { place: { kind: 'folder', path: '/x' } } }) },
  };
  for (const [name, localStorage] of Object.entries(cases)) {
    const page = await loadOverviewPage(golden, { sessions: 3, ready: true, state: () => 'running', localStorage });
    try {
      const { w, env } = page;
      const add = (/** @type {string} */ step, /** @type {object} */ extra = {}) => steps.push({ step: `${name}: ${step}`, ...extra, ...page.snap() });
      add('loaded', { prefs: JSON.stringify(w.eval('overviewPrefs')) });
      w.openSessionOverview();
      add('opened');
      w.closeSessionOverview('page');
      w.openSessionOverview({ projectId: 'p1' });
      await env.settle();
      add('a project\'s page', { prefs: JSON.stringify(w.eval('overviewPrefs')) });
    } finally {
      page.env.close();
    }
  }
  return { steps };
};

// ---- Hooks other scripts call ----

SCENARIOS['hooks'] = golden => run(golden, { sessions: 3, ready: true, state: () => 'running' }, async (page, add) => {
  const { w, env } = page;
  w.openSessionOverview();
  page.snap();
  w.toggleGridView();
  await env.settle();
  add('toggleGridView (grid-view) toggles the page: the focused session opens normally');
  w.toggleGridView();
  await env.settle();
  add('and toggles it on again');
  w.openSessionOverview();
  page.snap();
  w.closeSessionOverview('page');
  add('a viewer closing the page covers it on the Sessions tab', { covered: w.eval('ovState').covered });
  add('reopenCoveredOverview (Settings closed)', { reopened: w.reopenCoveredOverview() });
  add('the model and the panel read these', {
    open: w.isSessionOverviewOpen(), key: w.overviewPrefsKey(), scope: w.overviewProjectScope(),
    ensured: !!w.ensureOverviewPrefs(), applied: JSON.stringify(w.overviewAppliedPrefs().filters),
    folder: w.overviewFolderOf({ projectPath: '/demo/alpha/.claude/worktrees/spike' }),
    folderLabel: w.overviewFolderLabel(''),
    project: w.overviewProjectOf(w.sessionMap.get(page.ids[0])),
    sessions: w.overviewSessions().map(s => page.short(s.sessionId)),
  });
  add('merging prefs', { merged: JSON.stringify(w.mergeOverviewPrefs({ a: { x: 1 }, dock: { t: 1 }, list: [1] }, { a: { y: 2 }, dock: { t: 2 }, list: [2], b: 3 })) });
});

module.exports = { SCENARIOS, GOLDENS, legacyOverview, rect };
