// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// Named scenarios of the main page's app shell (legacy app.js; later the TypeScript
// modules that replace it), each `async (golden, variant) => { steps }`. Every step is a
// snapshot (app-page.js snap): the html of some regions (svg icons and scripts left out),
// the window.api calls since the previous step, the terminal log (what the fake xterm was
// told), dialogs (confirm, alert), window.open calls, console output, errors, localStorage
// and sessionStorage, the page's state (the lexical globals the other scripts read by
// bare name) and the number of pending timers. A part that did not change since the step
// before reads '= the step before'.
//
// Only what app.js does is meant to be captured; what the islands do (the Overview, the
// project page, the dialogs) shows where app.js calls into it.
//
// Pitfalls for the converter (what these goldens pin, found while writing them):
//  - The order of the window.api calls at boot (the 'boot' steps keep what the scripts
//    called while loading): subscriptions of every island first, in the islands' install
//    order, then app.js's: onTerminalData, onSessionDetected, onSessionForked,
//    onProcessExited, onTerminalNotification, onCliBusyState, onCliSubagentState,
//    getSessionStates, onWindowVisibility, onRemoteViewing, onRemoteMarkRead, getSetting
//    (searchTitlesOnly), getSetting (global), onGlobalSettingsChanged, getProjects x2,
//    getProjectTree x2, listSchedules, onProjectWindowRun, onOpenSessionAlert,
//    onProjectsChanged, getProcessUsage, onStatusUpdate, onUpdaterEvent, getUsage,
//    getCodexUsage, onHarnessesChanged, then the later scripts' own.
//  - Several islands subscribe to the same event (onSessionDetected, onSessionForked,
//    onProcessExited, onCliBusyState) BEFORE app.js does: their listeners run first.
//  - setTimeout(…, 30000) of the idle poll, setInterval 30 s (time-ago), 15 s (resources),
//    5 min (quota) and setTimeout 100 (xterm warm-up) are the page's timers: see
//    pendingTimers.
const { loadAppPage, session, folder, project, manyFolders, iso } = require('./app-page');

/** @import { AppPage, AppPageOptions, AddStep, Scenario, ScenarioBody } from './app-page-types' */
/** @import { Golden } from '../types' */

/** @type {Record<string, Scenario>} */
const SCENARIOS = {};

/** The regions most steps take. */
const LIST = '#sidebar-content';
const HEADER = '#terminal-header';
const STATUS = '#status-bar';
const TABS = '#sidebar-tabs';

/**
 * Loads the page, runs `body(page, add)` and closes it. `add(name, regions, extra)` takes a step.
 * @param {Golden} golden
 * @param {AppPageOptions['variant']} variant
 * @param {AppPageOptions} opts
 * @param {ScenarioBody} body
 */
async function run(golden, variant, opts, body) {
  const page = await loadAppPage(golden, { ...opts, variant: variant || 'legacy' });
  /** @type {object[]} */
  const steps = [];
  /** @type {AddStep} */
  const add = (name, regions = [], extra = {}, options = {}) => {
    steps.push({ step: name, ...extra, ...page.snap(regions, options) });
  };
  try {
    await body(page, add);
  } finally {
    page.close();
  }
  return { steps };
}

/** Defines a scenario. @param {string} name @param {AppPageOptions | ((golden: Golden) => AppPageOptions)} opts @param {ScenarioBody} body */
const scenario = (name, opts, body) => {
  SCENARIOS[name] = (golden, variant) => run(golden, variant, typeof opts === 'function' ? opts(golden) : opts, body);
};

/** @type {(el: HTMLElement) => el is HTMLInputElement} */
const isInput = el => 'placeholder' in el && 'value' in el;

/** The display of the main area's pages and the sidebar's panes: which one is on screen. @param {AppPage} page */
const shown = page => {
  const doc = page.doc;
  const byId = (/** @type {string} */ id) => {
    const el = doc.getElementById(id);
    if (!el) throw new TypeError(`no #${id}`);
    return el;
  };
  const searchInput = () => {
    const el = byId('search-input');
    if (!isInput(el)) throw new TypeError('#search-input is not an input');
    return el;
  };
  const look = (/** @type {string} */ id) => {
    const el = doc.getElementById(id);
    if (!el) return 'absent';
    /** @type {string[]} */
    const parts = [];
    if (el.style.display) parts.push(`display:${el.style.display}`);
    if (el.hidden) parts.push('hidden');
    return parts.join(' ') || 'shown';
  };
  return {
    main: Object.fromEntries(['placeholder', 'terminal-area', 'terminal-header', 'grid-viewer', 'stats-viewer', 'memory-viewer', 'plan-viewer', 'project-viewer', 'settings-viewer', 'process-viewer', 'jsonl-viewer', 'stopped-session'].map(id => [id, look(id)])),
    sidebar: Object.fromEntries(['sidebar-content', 'projects-content', 'plans-content', 'stats-content', 'memory-content', 'session-filters', 'search-bar', 'overview-panel', 'files-filters', 'plans-filters', 'donate-bar', 'search-actions'].map(id => [id, look(id)])),
    sidebarClass: byId('sidebar').className,
    sidebarWidth: byId('sidebar').style.width,
    tabs: [...doc.querySelectorAll('#sidebar-tabs .sidebar-tab')].map(t => `${t.getAttribute('data-tab') || t.id}:${[...t.classList].filter(c => c !== 'sidebar-tab').sort().join('.')}`),
    searchPlaceholder: searchInput().placeholder,
    searchValue: searchInput().value,
    searchBar: byId('search-bar').className,
  };
};

const SESSIONS_ONE = () => [folder('/work/alpha', [session('a1', { name: 'Fix the login bug' }, 5)])];

// ======================================================================
// Boot: every window mode
// ======================================================================

/** The sessions of the page's first folder. @param {import('./app-page-types').AppPage} page */
const sessionsOf = page => {
  const [first] = page.cfg.folders;
  if (!first) throw new Error('app-shell scenarios: the page has no folder');
  return first.sessions;
};

scenario('boot-main-empty', { keepLoad: true }, async (page, add) => {
  // Every subscription and call the scripts made while loading, in order, and the whole page.
  add('the page after boot, no projects', ['body'], { shown: shown(page) });
});

scenario('boot-main-one-session', { folders: SESSIONS_ONE() }, async (page, add) => {
  add('one project with one session', [LIST, STATUS, HEADER, TABS], { shown: shown(page) });
});

scenario('boot-main-many', () => ({
  folders: manyFolders(),
  tree: { projects: [project('p1', 'Alpha', '/work/alpha', { sessions: [session('a2', {}, 15)] })] },
  active: ['a1', 'b1'],
  keepLoad: false,
}), async (page, add) => {
  add('many folders and sessions: archived and old rows, starred, slug group, two running PTYs', [LIST, STATUS, TABS], { shown: shown(page) });
  await page.tick(30000);
  add('after the first idle poll (running sessions poll fast)', [STATUS]);
});

scenario('boot-project-window', () => ({
  mode: 'project', folders: manyFolders(), tree: { projects: [project('p1', 'Alpha', '/work/alpha')] }, keepLoad: true,
}), async (page, add) => {
  add('a project window: no active session, no notices published, no status bar work, no onProjectWindowRun', ['body'], { shown: shown(page) });
  add('listeners of this window', [], { listeners: page.listeners(['onProjectWindowRun', 'onOpenSessionAlert', 'onProjectsChanged', 'onTerminalData', 'onStatusUpdate', 'onUpdaterEvent', 'onWindowVisibility']) }, { state: false });
});

scenario('boot-project-window-with-saved-session', () => ({
  mode: 'project', folders: manyFolders(), tree: { projects: [project('p1', 'Alpha', '/work/alpha')] },
  sessionStorage: { activeSessionId: 'a1' }, localStorage: { activeSessionId: 'a1', lastTab: 'projects' },
}), async (page, add) => {
  add('a saved active session and last tab are ignored in a project window', [HEADER, STATUS], { shown: shown(page) });
});

scenario('boot-note-window', { mode: 'note', folders: SESSIONS_ONE(), tree: { projects: [project('p1', 'Alpha', '/work/alpha')] } }, async (page, add) => {
  add('the project note window', ['body'], { shown: shown(page) });
});

scenario('boot-compare-window', { mode: 'compare', folders: SESSIONS_ONE(), tree: { projects: [project('p1', 'Alpha', '/work/alpha')] } }, async (page, add) => {
  add('a Git compare window (a project window with ?compare=)', [STATUS, '#project-viewer'], { shown: shown(page), window: page.state().window }, { state: true });
});

scenario('boot-gitfile-window', { mode: 'gitfile', folders: SESSIONS_ONE(), tree: { projects: [project('p1', 'Alpha', '/work/alpha')] } }, async (page, add) => {
  add('a Git file window (a project window with ?file=)', [STATUS, '#project-viewer'], { shown: shown(page) });
});

scenario('boot-session-window', () => ({
  mode: 'session', folders: manyFolders(), active: ['a1'], sessionId: 'a1',
  states: [{ sessionId: 'a1', projectPath: '/work/alpha', name: 'Fix the login bug', runtime: 'claude' }],
  localStorage: { activeSessionId: 'b1', lastTab: 'projects' }, sessionStorage: { activeSessionId: 'b1' },
  keepLoad: true,
}), async (page, add) => {
  add('a session window opens its own session; nothing is saved or restored (no onProjectWindowRun, no notices)', ['body'], { shown: shown(page) });
  add('listeners of this window', [], { listeners: page.listeners(['onProjectWindowRun', 'onOpenSessionAlert', 'onProjectsChanged', 'onTerminalData', 'onStatusUpdate', 'onWindowVisibility', 'onMoveSessionToWindow']) }, { state: false });
});

scenario('boot-session-window-gone', () => ({
  mode: 'session', folders: manyFolders(), sessionId: 'nobody', states: [],
}), async (page, add) => {
  add('a session window whose session is gone closes itself', [HEADER], { shown: shown(page) });
});

// ======================================================================
// Boot: what is restored
// ======================================================================

scenario('boot-last-tab-projects', () => ({
  folders: manyFolders(), tree: { projects: [project('p1', 'Alpha', '/work/alpha')] }, localStorage: { lastTab: 'projects' },
}), async (page, add) => {
  add('the Projects tab was the last one: the boot clicks it', [TABS, '#search-bar', '#donate-bar'], { shown: shown(page) });
});

scenario('boot-last-tab-not-remembered', () => ({ folders: manyFolders(), localStorage: { lastTab: 'plans' } }), async (page, add) => {
  add('Plans is not a remembered tab: the page stays on Sessions', [TABS], { shown: shown(page) });
});

scenario('boot-restore-active-session-stopped', () => ({
  folders: manyFolders(), sessionStorage: { activeSessionId: 'a2' }, localStorage: { activeSessionId: 'a2' },
}), async (page, add) => {
  add('the saved active session is not running: its messages show, it is not started again', [HEADER, '#stopped-session', '#jsonl-viewer-title', STATUS], { shown: shown(page) });
});

scenario('boot-restore-active-session-local-only', () => ({
  folders: manyFolders(), active: ['a2'], localStorage: { activeSessionId: 'a2' },
}), async (page, add) => {
  add('only localStorage has it (the Electron process restarted); the session runs', [HEADER, '#terminals'], { shown: shown(page) });
});

scenario('boot-restore-active-session-archived', () => ({
  folders: manyFolders(), sessionStorage: { activeSessionId: 'a5' }, localStorage: { activeSessionId: 'a5' },
}), async (page, add) => {
  add('the saved session is archived: no active session, the saved one is removed', [HEADER], { shown: shown(page) });
});

scenario('boot-restore-active-session-unknown', () => ({
  folders: manyFolders(), sessionStorage: { activeSessionId: 'gone' }, localStorage: { activeSessionId: 'gone' },
}), async (page, add) => {
  add('the saved session no longer exists: cleared', [HEADER], { shown: shown(page) });
});

scenario('boot-restore-persisted-terminals', () => ({
  folders: manyFolders(),
  localStorage: {
    activeSessionId: 'T1',
    'persistedRawTerminals.v1': JSON.stringify([
      { sessionId: 'T1', projectPath: '/work/alpha', type: 'terminal', modified: iso(3) },
      { sessionId: 'T2', projectPath: '/work/delta', type: 'terminal', modified: iso(9) },
    ]),
  },
}), async (page, add) => {
  add('saved raw terminals come back as rows, are reopened hidden, and the active one is shown', [LIST, HEADER, '#terminals', STATUS], { shown: shown(page) });
});

scenario('boot-restore-session-notices', () => ({
  folders: manyFolders(),
  localStorage: { sessionNotices: JSON.stringify({ ready: ['a2', 'b1'], attention: ['a3'] }) },
  keepLoad: true,
}), async (page, add) => {
  add('unread and needs-you marks saved before the restart are back and published to main', [LIST], { shown: shown(page) });
});

scenario('boot-settings-applied', () => ({
  folders: manyFolders(),
  settings: { global: { sidebarWidth: 420, visibleSessionCount: 2, sessionMaxAgeDays: 1 }, searchTitlesOnly: true },
}), async (page, add) => {
  add('saved width, session counts and the titles-only search toggle', [LIST, '#search-bar'], { shown: shown(page) });
});

scenario('boot-hidden-document', () => ({ folders: SESSIONS_ONE(), hidden: true, keepLoad: true }), async (page, add) => {
  add('document.hidden at start: the resource status waits for the page to be shown', [STATUS]);
});

// ======================================================================
// Sessions: open, show, stop, dismiss, launch
// ======================================================================

/** Opens a session the way a Resume button does. @param {AppPage} page @param {string} id */
const open = (page, id) => page.call(w => w.openSession(page.sessionOf(id)));
/** The regions of a session shown in the main area. */
const SHOWN = [HEADER, '#terminals', '#placeholder'];

scenario('open-session-running', () => ({ folders: manyFolders(), active: ['a1', 'b1'] }), async (page, add) => {
  await open(page, 'a1');
  add('a running session opens: its terminal is made, shown, remembered as the active one', [...SHOWN, LIST], { shown: shown(page) });
  await page.tick(3000);
  add('the poll after it', [HEADER]);
});

scenario('open-session-switch', () => ({ folders: manyFolders(), active: ['a1', 'b1'] }), async (page, add) => {
  await open(page, 'a1');
  await open(page, 'b1');
  add('a second session opened: both terminals mounted, the second shown', [...SHOWN, LIST]);
  await page.call(w => w.showSession('a1'));
  add('the first shown again (already open: no openTerminal)', [...SHOWN]);
});

scenario('open-session-resume-stopped', () => ({ folders: manyFolders(), active: [] }), async (page, add) => {
  await open(page, 'a2');
  add('a stopped session resumed (openTerminal asked to start it, resume options and runtime)', [...SHOWN]);
});

scenario('open-session-error', () => ({ folders: manyFolders(), cfg: { openTerminal: () => ({ ok: false, error: 'No such CLI' }) } }), async (page, add) => {
  await open(page, 'a2');
  add('main could not start it: the error goes into the terminal, the entry is closed', [...SHOWN]);
  await page.call(w => w.openSession(page.sessionOf('a2')));
  add('opened again: the closed entry is destroyed and made anew', [...SHOWN]);
});

scenario('open-session-archived-confirmed', () => ({ folders: manyFolders(), active: [] }), async (page, add) => {
  await page.call(w => w.openSession(page.sessionOf('a5')));
  add('an archived session: confirm, unarchive (archiveSession), reload, then opened', [...SHOWN, LIST], { shown: shown(page) });
});

scenario('open-session-archived-declined', () => ({ folders: manyFolders(), confirm: false }), async (page, add) => {
  await page.call(w => w.openSession(page.sessionOf('a5')));
  add('declined: nothing happens', [...SHOWN]);
});

scenario('stop-session-confirmed', () => ({ folders: manyFolders(), active: ['a1'] }), async (page, add) => {
  await open(page, 'a1');
  add('a running session on screen', [HEADER]);
  await page.env.click('#terminal-stop-btn');
  add('Stop clicked, confirmed: stopSession, the PTY forgotten, the header gone, the sidebar redrawn', [...SHOWN, LIST]);
});

scenario('stop-session-declined', () => ({ folders: manyFolders(), active: ['a1'], confirm: false }), async (page, add) => {
  await open(page, 'a1');
  await page.env.click('#terminal-stop-btn');
  add('Stop clicked, declined: nothing stops', [...SHOWN]);
});

scenario('stop-session-unconfirmed', () => ({ folders: manyFolders(), active: ['a1'], cfg: { stopSession: () => ({ ok: true, unconfirmed: true, error: 'The agent may still run in its service.' }) } }), async (page, add) => {
  await open(page, 'a1');
  await page.env.click('#terminal-stop-btn');
  add('main could not confirm the stop: an alert says so, the terminal closes anyway', [...SHOWN]);
});

scenario('launch-new-session', () => ({ folders: SESSIONS_ONE(), tree: { projects: [project('p1', 'Alpha', '/work/alpha')] } }), async (page, add) => {
  await page.call(w => w.launchNewSession({ projectPath: '/work/alpha' }));
  add('a new session: a temporary id, a pending row injected at once, its terminal, openTerminal(new)', [...SHOWN, LIST], { shown: shown(page) });
  await page.call(w => w.launchNewSession({ projectPath: '/work/alpha', projectId: 'p1', trackId: 't1' }, { runtime: 'codex', scheduleId: 'sch1' }, { focus: false }));
  add('a second one from a project track, codex, started by a schedule, not focused', [...SHOWN, LIST]);
});

scenario('launch-new-session-error', () => ({ folders: SESSIONS_ONE(), cfg: { openTerminal: () => ({ ok: false, error: 'spawn failed' }) } }), async (page, add) => {
  await page.call(w => w.launchNewSession({ projectPath: '/work/alpha' }));
  add('openTerminal refused: the error in the terminal, the entry closed, and the terminal shown', [...SHOWN, LIST]);
});

scenario('dismiss-pending-session', () => ({ folders: SESSIONS_ONE() }), async (page, add) => {
  await page.call(w => w.launchNewSession({ projectPath: '/work/alpha' }));
  add('a pending session that is not running (no PTY in the poll)', [LIST]);
  await page.env.click('.session-dismiss-btn');
  add('Dismiss: the row, the terminal and the pending entry go; the header hides', [...SHOWN, LIST]);
});

scenario('new-session-then-poll-running', () => ({ folders: SESSIONS_ONE() }), async (page, add) => {
  await page.call(w => w.launchNewSession({ projectPath: '/work/alpha' }));
  page.cfg.active.push('00000000-0000-4000-8000-000000000001');
  await page.tick(3000);
  add('the PTY shows in the poll: a new running session is news (event time), no longer dismissible', [LIST, HEADER, STATUS]);
});

scenario('process-exited-intentional', () => ({ folders: manyFolders(), active: ['a1'] }), async (page, add) => {
  await open(page, 'a1');
  page.cfg.active.length = 0;
  await page.emit('onProcessExited', 'a1', 0, null, true);
  add('the user stopped it: its terminal is destroyed, the header hidden, the placeholder back', [...SHOWN, LIST]);
});

scenario('process-exited-crash', () => ({ folders: manyFolders(), active: ['a1'] }), async (page, add) => {
  await open(page, 'a1');
  page.cfg.active.length = 0;
  await page.emit('onProcessExited', 'a1', 1, null, false);
  add('it died: the terminal stays behind an exit banner, closed, the row stays', [...SHOWN, LIST]);
  await page.emit('onProcessExited', 'a1', null, 'SIGKILL', false);
  add('again, with a signal', [HEADER]);
});

scenario('process-exited-pending-crash', () => ({ folders: SESSIONS_ONE() }), async (page, add) => {
  await page.call(w => w.launchNewSession({ projectPath: '/work/alpha' }));
  await page.emit('onProcessExited', '00000000-0000-4000-8000-000000000001', 2, null, false);
  add('a pending session that died is marked exited; its row stays', [LIST, ...SHOWN]);
});

scenario('process-exited-terminal-session', () => ({
  folders: manyFolders(), active: ['T1'],
  localStorage: { 'persistedRawTerminals.v1': JSON.stringify([{ sessionId: 'T1', projectPath: '/work/alpha', type: 'terminal', modified: iso(3) }]), activeSessionId: 'T1' },
}), async (page, add) => {
  add('a raw terminal restored and running', [LIST, HEADER]);
  page.cfg.active.length = 0;
  await page.emit('onProcessExited', 'T1', 0, null, false);
  add('its shell exited: terminal, row and the saved copy go', [LIST, ...SHOWN]);
});

scenario('session-detected-rekey', () => ({ folders: SESSIONS_ONE() }), async (page, add) => {
  await page.call(w => w.launchNewSession({ projectPath: '/work/alpha' }, { runtime: 'codex' }));
  page.cfg.active.push('real-1');
  sessionsOf(page).unshift(session('real-1', { summary: 'The real one', runtime: 'codex' }, 0));
  add('before: a temporary id', [LIST, HEADER]);
  await page.emit('onSessionDetected', '00000000-0000-4000-8000-000000000001', 'real-1');
  add('onSessionDetected: everything moves to the real id (active session, pending entry, terminal map, header), the sidebar reloads', [LIST, HEADER, '#terminals']);
});

scenario('session-detected-unknown', () => ({ folders: SESSIONS_ONE() }), async (page, add) => {
  await page.emit('onSessionDetected', 'nobody', 'somebody');
  add('a re-key of a session this window does not have is ignored', [LIST]);
});

scenario('session-forked-rekey', () => ({ folders: SESSIONS_ONE(), active: ['a1'] }), async (page, add) => {
  await open(page, 'a1');
  sessionsOf(page).unshift(session('a1-fork', { summary: 'The fork' }, 0));
  page.cfg.active.push('a1-fork');
  await page.emit('onSessionForked', 'a1', 'a1-fork');
  add('onSessionForked: the open session continues under the new id; the header name follows the row', [LIST, HEADER, '#terminals']);
});

module.exports = { SCENARIOS, run, scenario, shown, LIST, HEADER, STATUS, TABS, SESSIONS_ONE };
