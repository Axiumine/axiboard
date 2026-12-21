// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The keyboard golden (R22b): what every keyboard shortcut of the main page does today, in the
// main window and in the detached sidebar window, with a dialog open and closed, and in which
// order Escape closes what is open. It is the safety net for a later change of how the page
// takes its keys (one keymap instead of the global keydown of app/shell/tabs.ts, and no more
// patching of the listeners and lookups by views/sidebar/two-windows.ts): the goldens record the
// CURRENT behaviour, nothing is a wish.
//
// THE PAGE. testing/golden/r22a/app-page.js: index.html with every classic script and the islands
// bundle, in jsdom. THE DETACHED SIDEBAR. The page's own detach: opts.sidebarWindow makes
// window.open('about:blank', ...) (taken at creation by the sidebar bridge as nativeOpen) return a
// second jsdom window, then page.detach() clicks #sidebar-detach-btn, and the real undock code
// (views/sidebar/undock.tsx) builds that window's page, moves #sidebar into it and attaches the
// bridge to it (nothing is moved or attached by hand here). With a second window the harness also makes
// jsdom's selector engine answer "no match" where it throws an internal TypeError on a subtree whose
// nodes moved to the other window (see noMatchOnEngineError in app-page.js); a browser answers null.
//
// THE PAGE'S TABS. Opening a session leaves the sidebar on Projects, where Cmd+Shift+[ ] and Cmd+Arrows
// walk the project tree's session rows (FIXTURE has one project with a1 and b1); the Sessions tab shows
// the Session Overview, so a golden meant for the single view stays on Projects.
//
// WHAT A STEP RECORDS (every key is one line, in `keys`; the rest is the usual app-page snapshot:
// window.api calls since the step before, the page's state, timers...):
//   `<window> <target> <key> -> prevented=<defaultPrevented> overview=<open> active=<session> [paged=..]`
//   and, in `look`, the Session Overview, the active session, the focused element, and the overlays
//   (menus, dialogs, popovers, the Commands palette) in each of the two windows.
// Keys are KeyboardEvents created in the window they are dispatched in, bubbling and cancelable,
// on the body of the window unless a target is named. This page reports platform 'darwin': the
// shortcuts are Cmd-based (a Ctrl press is recorded where it matters). jsdom's navigator.platform is
// empty, so the few places that read it (the transcript find, Ctrl+S) take Ctrl: see their steps.
//
// NOT COVERED, and why: the tile view's window keydown (Cmd+Alt+Arrows, views/tiles/tile-view.ts:
// it acts only on a split layout on screen, which needs the tile fixtures), the Files tab's
// Search shortcut (Cmd+Shift+F, H, E: it acts only on a Files tab on screen, which needs layout
// jsdom lacks; its keys are pressed here with the gate closed), the Task Manager, the git graph, the settings
// search, the editor and terminal-manager's own key handlers (xterm is a fake here; its _handled
// flag is covered).
const { loadAppPage, manyFolders, project, session } = require('../r22a/app-page');

/** @type {Record<string, (golden: typeof import('../index'), variant?: 'legacy' | 'converted') => Promise<object>>} */
const SCENARIOS = {};

/** Loads the page, runs `body(page, add)` and closes it. */
async function run(/** @type {typeof import('../index')} */ golden, /** @type {'legacy' | 'converted' | undefined} */ variant, /** @type {import('../r22a/app-page').AppPageOptions} */ opts, /** @type {(page: import('./types').AppPage, add: import('./types').AddStep) => Promise<void>} */ body) {
  /** @type {import('./types').AppPage} */ const page = await loadAppPage(golden, { ...opts, variant: variant || 'legacy' });
  /** @type {object[]} */
  const steps = [];
  const add = (/** @type {string} */ name, /** @type {string[]} */ regions = [], /** @type {Record<string, unknown>} */ extra = {}) => {
    steps.push({ step: name, ...extra, ...page.snap(regions, { storage: false }) });
  };
  try {
    await body(page, add);
  } finally {
    page.close();
  }
  return { steps };
}

const scenario = (/** @type {string} */ name, /** @type {import('../r22a/app-page').AppPageOptions} */ opts, /** @type {(page: import('./types').AppPage, add: import('./types').AddStep) => Promise<void>} */ body) => {
  SCENARIOS[name] = (golden, variant) => run(golden, variant, opts, body);
};

// ---- Fixture and helpers ----

/** Two running sessions (a1 is Claude, b1 is Codex: the Commands palette is on for both), in one project. */
const FIXTURE = () => ({
  folders: manyFolders(),
  tree: { projects: [project('p1', 'Alpha', '/work/alpha', { sessions: [session('a1', {}, 2), session('b1', { runtime: 'codex' }, 7)] })] },
  active: ['a1', 'b1'],
  cfg: { catalogClis: ['claude', 'codex'] },
});
const DETACHED = () => ({ ...FIXTURE(), sidebarWindow: true });

/** A short name of an element: tag#id.classes. @param {Element | null} el */
const describe = el => (el ? `${el.localName}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).join('.') : ''}` : null);

/** What counts as an overlay: menus, dialogs, popovers, the Commands palette, the find bars. */
const OVERLAYS = '.ctx-menu, [class*="overlay"], [class*="popover"], .cmdp, .message-search-bar, .jsonl-find';
/** The overlays of one window's document, by the platform's own querySelectorAll (the page's patched one also answers with the other window's). The sidebar's own always-there drop overlay and what is hidden (the find bar once closed stays in the page, display none) are left out. @param {import('./types').KeyboardWindow} win */
const overlaysOf = win => [...win.Document.prototype.querySelectorAll.call(win.document, OVERLAYS)].filter(el => el.id !== 'sidebar-drop-overlay' && !el.closest('#sidebar-drop-overlay') && el.style.display !== 'none').map(describe);

/** Opens a1 and b1: b1 is the active session. Opening a session leaves the sidebar on the Projects tab, where the navigation keys walk the project tree's rows (FIXTURE has a project with both sessions). @param {import('./types').AppPage} page */
async function openBoth(page) {
  await page.call(w => w.openSession(page.sessionOf('a1')));
  await page.call(w => w.openSession(page.sessionOf('b1')));
}

/** The Session Overview, the maximized card, the active session. @type {(page: import('./types').AppPage) => { open: boolean, maximized: string | null, active: string | null }} */
const overviewOf = page => JSON.parse(String(page.env.eval(`JSON.stringify({
  open: !!isSessionOverviewOpen(), maximized: (typeof overviewMaximizedId === 'function' ? overviewMaximizedId() : null) || null, active: activeSessionId || null })`)));

/** Where things are now: the overview, the active session, the focus, the overlays of each window. @param {import('./types').AppPage} page */
function look(page) {
  const o = overviewOf(page);
  const child = page.child();
  return {
    overview: o.open, maximized: o.maximized, activeSession: o.active,
    focus: describe(page.activeElementInPage()),
    sidebarIn: page.findInPage('#sidebar') ? (page.findInPage('#sidebar').ownerDocument === page.doc ? 'main' : 'child') : 'none',
    overlays: { main: overlaysOf(page.w), child: child ? overlaysOf(child) : null },
  };
}

/**
 * A key as people write it. @param {string} k @param {import('./types').KeyInit} init
 */
const labelOf = (k, init) => [init.metaKey && 'Cmd', init.ctrlKey && 'Ctrl', init.altKey && 'Alt', init.shiftKey && 'Shift', init._handled && '(_handled)', k + (init.code ? `[${init.code}]` : '')].filter(Boolean).join('+');

/**
 * @typedef {object} Press
 * @property {'main' | 'child'} [in]  the window (default main)
 * @property {string} key
 * @property {import('./types').KeyInit} [init]
 * @property {string | undefined} [target]  a selector in that window (default the body)
 */

/**
 * Presses the keys in order; one line each: where, on what, which key, whether the page cancelled it, and
 * the Session Overview and the active session after it. @param {import('./types').AppPage} page @param {Press[]} presses
 */
async function press(page, presses) {
  /** @type {string[]} */
  const lines = [];
  for (const p of presses) {
    const where = p.in || 'main';
    const prevented = await page.press(where, p.key, p.init || {}, p.target || null);
    const o = overviewOf(page);
    lines.push(`${where} ${p.target || 'body'} ${labelOf(p.key, p.init || {})} -> prevented=${prevented} overview=${o.open}${o.maximized ? ` maximized=${o.maximized}` : ''} active=${o.active}`);
  }
  return lines;
}

const CMD = { metaKey: true };
const CMD_SHIFT = { metaKey: true, shiftKey: true };
/** The global shortcuts of app/shell/tabs.ts and grid-view.ts's session navigation, from a window's body. */
/** @type {(w: 'main' | 'child', target?: string) => Press[]} */ const NAV = (w, target = undefined) => [
  { in: w, target, key: ']', init: { ...CMD_SHIFT, code: 'BracketRight' } },
  { in: w, target, key: '[', init: { ...CMD_SHIFT, code: 'BracketLeft' } },
  { in: w, target, key: 'ArrowRight', init: CMD },
  { in: w, target, key: 'ArrowLeft', init: CMD },
  { in: w, target, key: 'ArrowDown', init: CMD },
  { in: w, target, key: 'ArrowUp', init: CMD },
];
/** Keys that are not shortcuts, or are shortcuts with the wrong modifiers. */
/** @type {(w: 'main' | 'child', target?: string) => Press[]} */ const NOT_SHORTCUTS = (w, target = undefined) => [
  { in: w, target, key: 'x' },
  { in: w, target, key: 'ArrowRight' },
  { in: w, target, key: 'g', init: CMD },
  { in: w, target, key: 'Enter', init: CMD },
  { in: w, target, key: 'g', init: { ctrlKey: true, shiftKey: true } },
  { in: w, target, key: 'ArrowRight', init: { ctrlKey: true } },
  { in: w, target, key: 'g', init: { ...CMD_SHIFT, altKey: true } },
  { in: w, target, key: 'ArrowRight', init: { ...CMD, altKey: true } },
  { in: w, target, key: ']', init: { ...CMD_SHIFT, altKey: true, code: 'BracketRight' } },
  { in: w, target, key: 'ArrowRight', init: { ...CMD_SHIFT } },
];
/** @type {(w: 'main' | 'child', target?: string) => Press} */ const G = (w, target = undefined) => ({ in: w, target, key: 'g', init: CMD_SHIFT });

/** Opens the Session Overview with Cmd+Shift+G in the main window and lets it settle. @param {import('./types').AppPage} page */
async function openOverview(page) {
  if (overviewOf(page).open) return;
  await press(page, [G('main', undefined)]);
  await page.tick(100);
}

/** A text field in a window, to press into (the page has the sidebar's search box; a textarea is added). @param {{ document: Document }} win @param {string} id @param {string} [className] */
function addTextarea(win, id, className = '') {
  const ta = win.document.createElement('textarea');
  ta.id = id;
  if (className) ta.className = className;
  win.document.body.appendChild(ta);
  return ta;
}

// ======================================================================
// a. The global shortcuts, the sidebar in the main window
// ======================================================================

scenario('global-attached-single-view', FIXTURE(), async (page, add) => {
  await openBoth(page);
  addTextarea(page.w, 'kb-probe');
  add('two sessions open, b1 in front', [], { look: look(page) });
  add('Cmd+Shift+] and [, Cmd+Arrows: the session navigation (two sessions: they cycle)', [], { keys: await press(page, NAV('main')), look: look(page) });
  add('keys that are not shortcuts, or have a modifier too many or too few', [], { keys: await press(page, NOT_SHORTCUTS('main')), look: look(page) });
  add('Cmd+Shift+G twice: the Session Overview, and back', [], { keys: await press(page, [G('main'), G('main')]), look: look(page) });
  add('in the sidebar search box: Cmd+Arrows move its cursor (not shortcuts), Cmd+Shift+[ and Cmd+Shift+G still are', [], {
    keys: await press(page, [
      { key: 'ArrowDown', init: CMD, target: '#search-input' },
      { key: 'ArrowRight', init: CMD, target: '#search-input' },
      { key: 'ArrowRight', init: { ...CMD, shiftKey: true }, target: '#search-input' },
      { key: ']', init: { ...CMD_SHIFT, code: 'BracketRight' }, target: '#search-input' },
      { key: 'x', target: '#search-input' },
      G('main', '#search-input'),
      G('main', '#search-input'),
    ]),
    look: look(page),
  });
  add('in another text field (a textarea): the same', [], {
    keys: await press(page, [
      { key: 'ArrowDown', init: CMD, target: '#kb-probe' },
      { key: '[', init: { ...CMD_SHIFT, code: 'BracketLeft' }, target: '#kb-probe' },
      G('main', '#kb-probe'),
      G('main', '#kb-probe'),
    ]),
    look: look(page),
  });
  const handled = [
    { key: 'g', init: { ...CMD_SHIFT, _handled: true } },
    { key: 'ArrowRight', init: { ...CMD, _handled: true } },
    { key: ']', init: { ...CMD_SHIFT, code: 'BracketRight', _handled: true } },
  ];
  add('a key a terminal already handled (e._handled) is left alone', [], { keys: await press(page, handled), look: look(page) });
});

scenario('global-attached-overview', FIXTURE(), async (page, add) => {
  await openBoth(page);
  addTextarea(page.w, 'kb-probe');
  await openOverview(page);
  add('the Session Overview is open', [], { look: look(page) });
  add('Cmd+Arrows and Cmd+Shift+[ ]: the overview moves its own selection (it hears them first)', [], { keys: await press(page, NAV('main')), look: look(page) });
  add('keys that are not shortcuts', [], { keys: await press(page, NOT_SHORTCUTS('main')), look: look(page) });
  add('in the search box and a textarea: Cmd+Arrows stay in the field; Cmd+Shift+] does not (it shows the next session, which leaves the overview)', [], {
    keys: await press(page, [
      { key: 'ArrowDown', init: CMD, target: '#search-input' },
      { key: ']', init: { ...CMD_SHIFT, code: 'BracketRight' }, target: '#search-input' },
      { key: 'ArrowDown', init: CMD, target: '#kb-probe' },
      { key: ']', init: { ...CMD_SHIFT, code: 'BracketRight' }, target: '#kb-probe' },
    ]),
    look: look(page),
  });
  await openOverview(page);
  add('Escape with nothing maximized: nothing', [], { keys: await press(page, [{ key: 'Escape' }]), look: look(page) });
  add('Cmd+Shift+G closes it; _handled keeps it open', [], { keys: await press(page, [{ key: 'g', init: { ...CMD_SHIFT, _handled: true } }, G('main')]), look: look(page) });
});

// ======================================================================
// b. The global shortcuts, the sidebar detached
// ======================================================================

/**
 * The sweep of a detached sidebar: the same keys from the main window's body, the sidebar window's body and its search box.
 * Some keys leave the Session Overview (Cmd+Shift+] from a text field shows a session): `when === 'overview'` opens it again before each step.
 */
async function detachedSweep(/** @type {import('./types').AppPage} */ page, /** @type {import('./types').AddStep} */ add, /** @type {string} */ when) {
  const prep = async () => { if (when === 'overview') await openOverview(page); };
  addTextarea(page.child(), 'kb-probe');
  /** @type {['main' | 'child', string | undefined, string][]} */ const rounds = [['main', undefined, "the main window's body"], ['child', undefined, "the sidebar window's body"], ['child', '#search-input', "the sidebar window's search box"], ['child', '#kb-probe', "a textarea in the sidebar window"]]; for (const [where, target, label] of rounds) {
    await prep();
    add(`${when}: the navigation keys in ${label}`, [], { keys: await press(page, NAV(where, target)), look: look(page) });
    await prep();
    add(`${when}: keys that are not shortcuts in ${label}`, [], { keys: await press(page, NOT_SHORTCUTS(where, target)), look: look(page) });
    await prep();
    add(`${when}: Cmd+Shift+G twice in ${label}`, [], { keys: await press(page, [G(where, target), G(where, target)]), look: look(page) });
    await prep();
    add(`${when}: _handled keys in ${label}`, [], { keys: await press(page, [{ in: where, target, key: 'g', init: { ...CMD_SHIFT, _handled: true } }, { in: where, target, key: 'ArrowRight', init: { ...CMD, _handled: true } }]), look: look(page) });
  }
}

scenario('global-detached-single-view', DETACHED(), async (page, add) => {
  await openBoth(page);
  await page.detach();
  add('the sidebar is in its own window, b1 in front', [], { look: look(page) });
  await detachedSweep(page, add, 'single view');
});

scenario('global-detached-overview', DETACHED(), async (page, add) => {
  await openBoth(page);
  await page.detach();
  await openOverview(page);
  add('the sidebar is in its own window, the Session Overview open', [], { look: look(page) });
  await detachedSweep(page, add, 'overview');
});

// ======================================================================
// c. The shortcuts that listen on the main window only
// ======================================================================

scenario('main-only-shortcuts', DETACHED(), async (page, add) => {
  await openBoth(page);
  // jsdom lays nothing out: the transcript viewer is given a box so the gate of its find sees it.
  Object.assign(page.doc.getElementById('jsonl-viewer'), { getClientRects: () => [{ x: 0, y: 0, width: 10, height: 10 }] });
  // ... and jsdom has no CSS Custom Highlight API, which the find bar's open() clears.
  page.w.CSS.highlights = { set() {}, delete() {} };
  add('two sessions open, b1 in front', [], { look: look(page) });
  const K = { ...CMD_SHIFT, code: 'KeyK' };
  const B = { ...CMD_SHIFT, code: 'KeyB' };
  const sweep = async (/** @type {string} */ when, /** @type {'main' | 'child'} */ where) => {
    const w = `the ${where === 'main' ? 'main' : "sidebar's"} window`;
    add(`${when}: Cmd+Shift+K in ${w} (the Commands palette)`, ['.cmdp'], { keys: await press(page, [{ in: where, key: 'k', init: K }]), look: look(page) });
    add(`${when}: Cmd+Shift+K again in ${w}`, ['.cmdp'], { keys: await press(page, [{ in: where, key: 'k', init: K }]), look: look(page) });
    add(`${when}: Cmd+Shift+B in ${w} (the Improve prompt window)`, [], { keys: await press(page, [{ in: where, key: 'b', init: B }]), look: look(page) });
    add(`${when}: Cmd+Shift+B again in ${w}`, [], { keys: await press(page, [{ in: where, key: 'b', init: B }]), look: look(page) });
    add(`${when}: Ctrl+S (Save Page is cancelled), Cmd+S in ${w}`, [], { keys: await press(page, [{ in: where, key: 's', init: { ctrlKey: true } }, { in: where, key: 's', init: CMD }]), look: look(page) });
    add(`${when}: Ctrl+F (the transcript's find; jsdom has no Mac platform, so Ctrl) and Cmd+F in ${w}`, [], {
      keys: await press(page, [{ in: where, key: 'f', init: { ctrlKey: true, code: 'KeyF' } }, { in: where, key: 'f', init: { ...CMD, code: 'KeyF' } }]), look: look(page),
    });
    add(`${when}: Cmd+Shift+F, H, E in ${w} (the Files search: no Files tab on screen)`, [], {
      keys: await press(page, ['F', 'H', 'E'].map(c => ({ in: where, key: c.toLowerCase(), init: { ...CMD_SHIFT, code: `Key${c}` } }))), look: look(page),
    });
    add(`${when}: Cmd+Alt+Arrows in ${w} (the tile view's keys: no split on screen)`, [], {
      keys: await press(page, ['ArrowLeft', 'ArrowRight'].map(k => ({ in: where, key: k, init: { ...CMD, altKey: true } }))), look: look(page),
    });
  };
  await sweep('attached', 'main');
  // The find bar stays open (its own keys close it): closed by hand before the sidebar leaves.
  await page.call(w => w.jsonlSearch.close(false));
  await page.detach();
  add('the sidebar is in its own window', [], { look: look(page) });
  await sweep('detached', 'main');
  await page.call(w => w.jsonlSearch.close(false));
  await sweep('detached', 'child');
});

// ======================================================================
// d. A dialog open
// ======================================================================

/** A dialog built outside React: ui/prompt-dialog.ts (listens on both windows, bubbling). @param {import('./types').AppPage} page */
const openPrompt = page => page.call(w => { w.__kbResult = null; w.showPromptDialog({ title: 'Name' }).then(value => { w.__kbResult = { value }; }); });
/** A React dialog: views/dialogs/dialogs.tsx's New session form (useGlobalEvent on both windows). @param {import('./types').AppPage} page */
const openReact = page => page.call(w => { w.__kbResult = null; return w.showNewSessionDialog({ projectPath: '/work/alpha' }); });
/** What the prompt answered, once it closed (null while it is open or for the React dialog). @param {import('./types').AppPage} page */
const answered = page => page.w.__kbResult || null;

/** The same rounds for a dialog, in the windows there are. `opened()` is how the page tells it is open. */
async function dialogRounds(/** @type {import('./types').AppPage} */ page, /** @type {import('./types').AddStep} */ add, /** @type {string} */ when, /** @type {(page: import('./types').AppPage) => Promise<unknown>} */ open, /** @type {boolean} */ detached) {
  const state = () => ({ look: look(page), answered: answered(page) });
  await open(page);
  add(`${when}: the dialog is open`, [], state());
  add(`${when}: Escape in the main window`, [], { keys: await press(page, [{ key: 'Escape' }]), ...state() });
  if (detached) {
    await open(page);
    add(`${when}: opened again`, [], state());
    add(`${when}: Escape in the sidebar window`, [], { keys: await press(page, [{ in: 'child', key: 'Escape' }]), ...state() });
  }
  await open(page);
  add(`${when}: opened again, then Cmd+Shift+G twice in the main window (does the overview toggle under it?), and Cmd+Shift+]`, [], {
    keys: await press(page, [G('main'), G('main'), { key: ']', init: { ...CMD_SHIFT, code: 'BracketRight' } }]), ...state(),
  });
  if (detached) {
    add(`${when}: Cmd+Shift+G twice in the sidebar window, and Cmd+Shift+]`, [], {
      keys: await press(page, [G('child'), G('child'), { in: 'child', key: ']', init: { ...CMD_SHIFT, code: 'BracketRight' } }]), ...state(),
    });
  }
  add(`${when}: a key that is not a shortcut, and Enter with the field empty`, [], { keys: await press(page, [{ key: 'x' }, { key: 'Enter' }]), ...state() });
  add(`${when}: Escape in the main window closes what Enter left open`, [], { keys: await press(page, [{ key: 'Escape' }]), ...state() });
  if (detached) {
    // The user last pressed in the sidebar's window: a dialog still opens in the main one, which comes forward.
    await press(page, [{ in: 'child', key: 'x' }]);
    page.env.fake.take();
    await open(page);
    add(`${when}: opened right after a key in the sidebar window`, [], state());
    add(`${when}: Escape in the main window closes it`, [], { keys: await press(page, [{ key: 'Escape' }]), ...state() });
  }
}

scenario('dialog-prompt', DETACHED(), async (page, add) => {
  await openBoth(page);
  add('two sessions open', [], { look: look(page) });
  await dialogRounds(page, add, 'attached', openPrompt, false);
  await page.detach();
  add('the sidebar is in its own window', [], { look: look(page) });
  await dialogRounds(page, add, 'detached', openPrompt, true);
});

scenario('dialog-react', DETACHED(), async (page, add) => {
  await openBoth(page);
  add('two sessions open', [], { look: look(page) });
  await dialogRounds(page, add, 'attached', openReact, false);
  await page.detach();
  add('the sidebar is in its own window', [], { look: look(page) });
  await dialogRounds(page, add, 'detached', openReact, true);
});

// ======================================================================
// e. Escape: what closes first
// ======================================================================

const MENU_ITEMS = [{ label: 'One', onClick() {} }, { label: 'Two', onClick() {} }];
/** A context menu (ui/context-menu.ts; its key and click listeners are added on the next tick). @param {import('./types').AppPage} page */
async function openMenu(page) {
  await page.call(w => w.showContextMenu(MENU_ITEMS, { x: 10, y: 10 }));
  await page.tick(10);
}
/** Puts a maximized card back (the overview keeps its maximized card while it is open). @param {import('./types').AppPage} page */
const unmaximize = async page => { const id = overviewOf(page).maximized; if (id) await page.call(w => w.toggleOverviewMaximize(id)); };
/** Maximizes the card of a session in the Session Overview. @param {import('./types').AppPage} page @param {string} id */
const maximize = async (page, id) => { if (overviewOf(page).maximized !== id) await page.call(w => w.toggleOverviewMaximize(id)); };

/** Escape, one press per step, so each step shows what that press closed. @param {import('./types').AppPage} page @param {import('./types').AddStep} add @param {'main' | 'child'} where @param {number} count */
async function escapes(page, add, where, count) {
  for (let i = 1; i <= count; i++) {
    add(`Escape ${i} in the ${where === 'main' ? 'main' : "sidebar's"} window`, [], { keys: await press(page, [{ in: where, key: 'Escape' }]), look: look(page), answered: answered(page) });
  }
}

/**
 * The Session Overview with a card maximized, a context menu over it and a prompt dialog over that.
 * @param {import('./types').AppPage} page
 * @param {import('./types').AddStep} add
 * @param {'main' | 'child'} lastIn  the window the user last pressed in (the menu opens there, the dialog in the main window)
 */
async function stack(page, add, lastIn) {
  await openOverview(page);
  await maximize(page, 'a1');
  if (lastIn === 'child') await press(page, [{ in: 'child', key: 'x' }]);
  await openMenu(page);
  await openPrompt(page);
  add(`the overview with a1 maximized, a menu and a prompt dialog over it (last key in the ${lastIn} window)`, [], { look: look(page), answered: answered(page) });
}

scenario('escape-order-attached', DETACHED(), async (page, add) => {
  await openBoth(page);
  add('two sessions open', [], { look: look(page) });
  await stack(page, add, 'main');
  await escapes(page, add, 'main', 5);
  // The same without the maximized card: a dialog of React and a menu over the Session Overview.
  await maximize(page, 'a1');
  await openReact(page);
  await openMenu(page);
  add('a1 maximized again, a React dialog and a menu over it', [], { look: look(page) });
  await escapes(page, add, 'main', 4);
  add('Cmd+Shift+G closes the overview', [], { keys: await press(page, [G('main')]), look: look(page) });
  await openMenu(page);
  add('single view, a menu', [], { look: look(page) });
  await escapes(page, add, 'main', 2);
});

scenario('escape-order-detached', DETACHED(), async (page, add) => {
  await openBoth(page);
  await page.detach();
  add('the sidebar is in its own window', [], { look: look(page) });
  await stack(page, add, 'child');
  await escapes(page, add, 'child', 5);
  // The user presses in the main window instead; the stack is rebuilt there.
  await press(page, [{ key: 'Escape' }]);
  await stack(page, add, 'main');
  await escapes(page, add, 'main', 5);
  // A menu opened from the sidebar window (it opens there), Escape pressed in the main window.
  await maximize(page, 'a1');
  await press(page, [{ in: 'child', key: 'x' }]);
  await openMenu(page);
  add('a menu in the sidebar window, the overview and a maximized card behind', [], { look: look(page) });
  await escapes(page, add, 'main', 2);
  await maximize(page, 'a1');
  await press(page, [{ in: 'child', key: 'x' }]);
  await openMenu(page);
  await openReact(page);
  add('a menu in the sidebar window (opened by a press there), a React dialog in the main window, a1 maximized', [], { look: look(page) });
  await escapes(page, add, 'child', 4);
});

// ======================================================================
// f. The Session Overview's own keys
// ======================================================================

/** The overview's keys, from one window. @param {import('./types').AppPage} page @param {import('./types').AddStep} add @param {'main' | 'child'} where @param {string} when */
async function overviewKeys(page, add, where, when) {
  const doc = where === 'child' ? page.child() : page.w;
  addTextarea(doc, `kb-probe-${where}`);
  addTextarea(doc, `kb-term-${where}`, 'xterm-helper-textarea');
  const probe = `#kb-probe-${where}`;
  const term = `#kb-term-${where}`;
  await openOverview(page);
  await unmaximize(page);
  add(`${when}: Cmd+Arrows and Cmd+Shift+[ ] move the selection of the overview (nothing maximized)`, [], { keys: await press(page, NAV(where)), look: look(page) });
  await openOverview(page);
  await unmaximize(page);
  add(`${when}: Cmd+Alt+Arrows (the dock's keys: no session is docked)`, [], { keys: await press(page, ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].map(k => ({ in: where, key: k, init: { ...CMD, altKey: true } }))), look: look(page) });
  await openOverview(page);
  await unmaximize(page);
  add(`${when}: Cmd+Arrows in a text field stay there, in a terminal's own textarea they move the selection (Cmd+Shift+] shows the next session from any field, which leaves the overview)`, [], {
    keys: await press(page, [
      { in: where, key: 'ArrowRight', init: CMD, target: '#search-input' },
      { in: where, key: 'ArrowRight', init: CMD, target: probe },
      { in: where, key: 'ArrowRight', init: CMD, target: term },
      { in: where, key: ']', init: { ...CMD_SHIFT, code: 'BracketRight' }, target: probe },
      { in: where, key: ']', init: { ...CMD_SHIFT, code: 'BracketRight' }, target: term },
    ]),
    look: look(page),
  });
  await openOverview(page);
  await unmaximize(page);
  add(`${when}: Escape with nothing maximized`, [], { keys: await press(page, [{ in: where, key: 'Escape' }]), look: look(page) });
  await openOverview(page);
  await maximize(page, 'a1');
  add(`${when}: a1 maximized; the same arrows are swallowed by the overview (cancelled, nothing moves)`, [], { keys: await press(page, NAV(where)), look: look(page) });
  await openOverview(page);
  await maximize(page, 'a1');
  add(`${when}: Escape from a text field, a terminal's textarea${where === 'main' ? ', a terminal' : ''} and the sidebar search box does not restore the card`, [], {
    keys: await press(page, [
      { in: where, key: 'Escape', target: probe },
      { in: where, key: 'Escape', target: term },
      ...(where === 'main' ? [{ in: where, key: 'Escape', target: '.terminal-container' }] : []),
      { in: where, key: 'Escape', target: '#search-input' },
    ]),
    look: look(page),
  });
  await openOverview(page);
  await maximize(page, 'a1');
  add(`${when}: Escape from the body restores the card`, [], { keys: await press(page, [{ in: where, key: 'Escape' }]), look: look(page) });
}

scenario('overview-keys-attached', DETACHED(), async (page, add) => {
  await openBoth(page);
  await openOverview(page);
  add('the Session Overview is open', [], { look: look(page) });
  await overviewKeys(page, add, 'main', 'attached');
});

scenario('overview-keys-detached', DETACHED(), async (page, add) => {
  await openBoth(page);
  await page.detach();
  await openOverview(page);
  add('the sidebar is in its own window, the Session Overview is open', [], { look: look(page) });
  await overviewKeys(page, add, 'main', 'detached');
  await overviewKeys(page, add, 'child', 'detached');
});

module.exports = { SCENARIOS };
