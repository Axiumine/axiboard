// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What the scenarios of keyboard-scenarios.js do with the page: the fixture, where things are, and the keys they press.

const { manyFolders, project, session } = require('./keyboard-page.ts');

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
const describe = (el) => (el ? elementName(el) : null);

/** @param {Element} el */
function elementName(el) {
  const id = el.id ? '#' + el.id : '';
  const names = typeof el.className === 'string' ? el.className.trim() : '';
  const classes = names ? '.' + names.split(/\s+/).join('.') : '';
  return `${el.localName}${id}${classes}`;
}

/** What counts as an overlay: menus, dialogs, popovers, the Commands palette, the find bars. */
const OVERLAYS = '.ctx-menu, [class*="overlay"], [class*="popover"], .cmdp, .message-search-bar, .jsonl-find';
/** The overlays of one window's document, by the platform's own querySelectorAll (the page's patched one also answers with the other window's). The sidebar's own always-there drop overlay and what is hidden (the find bar once closed stays in the page, display none) are left out. @param {import('./types').KeyboardWindow} win */
const overlaysOf = (win) => [...win.Document.prototype.querySelectorAll.call(win.document, OVERLAYS)].filter((el) => el.id !== 'sidebar-drop-overlay' && !el.closest('#sidebar-drop-overlay') && el.style.display !== 'none').map(describe);

/** Opens a1 and b1: b1 is the active session. Opening a session leaves the sidebar on the Projects tab, where the navigation keys walk the project tree's rows (FIXTURE has a project with both sessions). @param {import('./types').AppPage} page */
async function openBoth(page) {
  await page.call((w) => w.openSession(page.sessionOf('a1')));
  await page.call((w) => w.openSession(page.sessionOf('b1')));
}

/** The Session Overview, the maximized card, the active session. @type {(page: import('./types').AppPage) => { open: boolean, maximized: string | null, active: string | null }} */
const overviewOf = (page) =>
  JSON.parse(
    String(
      page.env.eval(`JSON.stringify({
  open: !!isSessionOverviewOpen(), maximized: (typeof overviewMaximizedId === 'function' ? overviewMaximizedId() : null) || null, active: activeSessionId || null })`),
    ),
  );

/** The window the sidebar is in. @param {import('./types').AppPage} page */
function sidebarPlace(page) {
  const sidebar = page.findInPage('#sidebar');
  if (!sidebar) return 'none';
  return sidebar.ownerDocument === page.doc ? 'main' : 'child';
}

/** Where things are now: the overview, the active session, the focus, the overlays of each window. @param {import('./types').AppPage} page */
function look(page) {
  const o = overviewOf(page);
  const child = page.child();
  return {
    overview: o.open,
    maximized: o.maximized,
    activeSession: o.active,
    focus: describe(page.activeElementInPage()),
    sidebarIn: sidebarPlace(page),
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
    const maximized = o.maximized ? ` maximized=${o.maximized}` : '';
    lines.push(`${where} ${p.target || 'body'} ${labelOf(p.key, p.init || {})} -> prevented=${prevented} overview=${o.open}${maximized} active=${o.active}`);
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

module.exports = { FIXTURE, DETACHED, openBoth, overviewOf, look, press, CMD, CMD_SHIFT, NAV, NOT_SHORTCUTS, G, openOverview, addTextarea };
