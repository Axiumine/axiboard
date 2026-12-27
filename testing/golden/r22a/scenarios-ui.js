// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// More scenarios of the main page's app shell (scenarios.js has the boot and the session
// flows): the sidebar's tabs, the search box (per tab, titles only, errors, the search
// actions), the archive toggle and the list's controls, the sidebar's toggle and width,
// the keyboard shortcuts, onProjectsChanged, the activity and unread marks of the IPC
// events, the status bar (counts, activity text, resources and the rows' memory, the
// updater and its toast, the quota gauges), the time-ago timer, the global settings
// event, the project windows' relayed calls and a session alert. They add to SCENARIOS.
const { SCENARIOS, scenario, shown, LIST, HEADER, STATUS, TABS, SESSIONS_ONE } = require('./scenarios');
const { session, project, manyFolders } = require('./app-page');

/** @param {import('./app-page-types').AppPage} page */
const sidebarWidth = (page) => {
  const sidebar = page.doc.getElementById('sidebar');
  if (!sidebar) throw new TypeError('no #sidebar');
  return sidebar.style.width;
};

const SEARCH = '#search-bar';
const ACTIONS = '#search-actions';
const TREE = () => ({ projects: [project('p1', 'Alpha', '/work/alpha', { sessions: [session('a2', {}, 15)] })] });

// ======================================================================
// Tabs
// ======================================================================

scenario(
  'ui-tabs-switch',
  () => ({ folders: manyFolders(), tree: TREE() }),
  async (page, add) => {
    for (const tab of ['projects', 'plans', 'memory', 'sessions']) {
      await page.env.click(`.sidebar-tab[data-tab="${tab}"]`);
      add(`the ${tab} tab clicked`, [TABS, SEARCH], { shown: shown(page) });
    }
    await page.env.click('.sidebar-tab[data-tab="stats"]');
    add('the Stats tab opens its page', [TABS], { shown: shown(page) });
    await page.env.click('#task-manager-tab');
    add('the Task Manager tab opens its page and lights while it shows', [TABS], { shown: shown(page) });
    await page.env.click('#global-settings-btn');
    add('the gear opens the global settings and lights while they show', [TABS], { shown: shown(page) });
    await page.env.click('.sidebar-tab[data-tab="sessions"]');
    add('back to Sessions', [TABS], { shown: shown(page) });
  },
);

scenario(
  'ui-tabs-session-shown',
  () => ({ folders: manyFolders(), tree: TREE(), active: ['a1'] }),
  async (page, add) => {
    await page.call((w) => w.openSession(page.sessionOf('a1')));
    await page.env.click('.sidebar-tab[data-tab="plans"]');
    add('a session on screen, then the Plans tab', [TABS, HEADER], { shown: shown(page) });
    await page.env.click('.sidebar-tab[data-tab="sessions"]');
    add('back on Sessions: the session area comes back', [TABS, HEADER], { shown: shown(page) });
  },
);

// ======================================================================
// Search
// ======================================================================

scenario(
  'ui-search-sessions',
  () => ({ folders: manyFolders(), tree: TREE(), active: ['a1'] }),
  async (page, add) => {
    await page.env.input('#search-input', 'login');
    add('typed: the clear button shows, the search waits 200 ms', [SEARCH]);
    await page.tick(200);
    add('the search ran: matches by id and by title, the list redrawn, the actions bar', [LIST, SEARCH, ACTIONS]);
    await page.env.click('#search-titles-toggle');
    await page.tick(200);
    add('titles only: saved, the search runs again with titlesOnly', [LIST, SEARCH, ACTIONS]);
    await page.env.input('#search-input', 'alpha');
    await page.tick(200);
    add('titles only matches project names too', [LIST, ACTIONS]);
    await page.env.click('#search-clear');
    add('the X clears the search: everything back, the input focused', [LIST, SEARCH, ACTIONS]);
    await page.env.input('#search-input', '   ');
    await page.tick(200);
    add('only spaces: the search is cleared', [SEARCH]);
  },
);

scenario(
  'ui-search-error',
  () => ({ folders: manyFolders(), cfg: { searchError: 'index locked' } }),
  async (page, add) => {
    await page.env.input('#search-input', 'login');
    await page.tick(200);
    add('the search failed: no match set, the list as it was', [LIST, SEARCH]);
  },
);

scenario(
  'ui-search-other-tabs',
  () => ({ folders: manyFolders(), tree: TREE() }),
  async (page, add) => {
    await page.env.click('.sidebar-tab[data-tab="plans"]');
    await page.env.input('#search-input', 'plan');
    await page.tick(200);
    add('on Plans: search(plan) and the plans list filtered', [SEARCH]);
    await page.env.click('#search-clear');
    add('cleared on Plans', [SEARCH]);
    await page.env.click('.sidebar-tab[data-tab="memory"]');
    await page.env.input('#search-input', 'notes');
    await page.tick(200);
    add('on Files: memory and opened files searched together', [SEARCH]);
    await page.env.click('#search-clear');
    add('cleared on Files', [SEARCH]);
    await page.env.click('.sidebar-tab[data-tab="projects"]');
    await page.env.input('#search-input', 'search');
    await page.tick(200);
    add('on Projects: the session search', [SEARCH, ACTIONS]);
  },
);

scenario(
  'ui-search-actions',
  () => ({ folders: manyFolders(), tree: TREE(), active: ['a1', 'a2'] }),
  async (page, add) => {
    await page.env.input('#search-input', 'the');
    await page.tick(200);
    add('a search with running results', [LIST, ACTIONS]);
    await page.call((w) => w.leaveOutOfSearch({ sessionId: 'a2' }));
    add('one result left out', [LIST, ACTIONS]);
    await page.env.click('#search-restore-btn');
    add('Restore brings it back', [LIST, ACTIONS]);
    await page.env.click('#search-stop-btn');
    add('Stop the running results (confirmed)', [LIST, ACTIONS]);
  },
);

// ======================================================================
// The list's controls
// ======================================================================

scenario(
  'ui-archive-toggle',
  () => ({ folders: manyFolders(), tree: TREE() }),
  async (page, add) => {
    await page.env.click('#archive-toggle');
    add('archived sessions shown', [LIST, '#archive-toggle']);
    await page.env.click('#archive-toggle');
    add('hidden again', [LIST, '#archive-toggle']);
  },
);

scenario(
  'ui-list-controls',
  () => ({ folders: manyFolders(), tree: TREE(), active: ['a2'] }),
  async (page, add) => {
    await page.env.change('#session-status-select', 'running');
    add('status: running', [LIST, '#session-filters']);
    await page.env.change('#session-status-select', 'all');
    await page.env.change('#session-pinned-select', 'pinned');
    add('pinned only', [LIST, '#session-filters']);
    await page.env.change('#session-pinned-select', 'all');
    await page.env.change('#session-order-select', 'priority');
    add('running and pinned first', [LIST, '#session-filters']);
    const toggle = page.doc.getElementById('group-folders-toggle');
    if (!(toggle instanceof page.w.HTMLInputElement)) throw new TypeError('no #group-folders-toggle');
    toggle.checked = true;
    await page.env.change('#group-folders-toggle');
    add('grouped by folders', [LIST, '#session-filters']);
    await page.env.click('#resort-btn');
    add('re-sort', [LIST]);
  },
);

// ======================================================================
// The sidebar's toggle and width
// ======================================================================

scenario(
  'ui-sidebar-toggle-resize',
  () => ({ folders: SESSIONS_ONE(), active: ['a1'], settings: { global: { theme: 'dark' } } }),
  async (page, add) => {
    await page.call((w) => w.openSession(page.sessionOf('a1')));
    await page.env.click('#sidebar-collapse-btn');
    add('collapsed', [], { shown: shown(page) });
    await page.env.click('#sidebar-expand-btn');
    add('expanded', [], { shown: shown(page) });
    const w = page.w;
    await page.env.dispatch('#sidebar-resize-handle', 'mousedown', { clientX: 300 }, 'MouseEvent');
    add('drag started', ['#sidebar-resize-handle'], { bodyStyle: page.doc.body.getAttribute('style') });
    for (const x of [100, 480, 900]) {
      w.dispatchEvent(new w.MouseEvent('mousemove', { clientX: x, bubbles: true }));
      await page.call(() => undefined);
      add(`moved to x=${x}`, [], { width: sidebarWidth(page) });
    }
    w.dispatchEvent(new w.MouseEvent('mouseup', { bubbles: true }));
    await page.call(() => undefined);
    add('dropped: the width saved in the global settings, the terminal refitted', ['#sidebar-resize-handle'], { bodyStyle: page.doc.body.getAttribute('style') });
    w.dispatchEvent(new w.MouseEvent('mousemove', { clientX: 400, bubbles: true }));
    w.dispatchEvent(new w.MouseEvent('mouseup', { bubbles: true }));
    await page.call(() => undefined);
    add('moves and ups without a drag do nothing', [], { width: sidebarWidth(page) });
  },
);

// ======================================================================
// Keyboard shortcuts
// ======================================================================

scenario(
  'ui-keyboard',
  () => ({ folders: manyFolders(), active: ['a1', 'b1'] }),
  async (page, add) => {
    await page.call((w) => w.openSession(page.sessionOf('a1')));
    await page.call((w) => w.openSession(page.sessionOf('b1')));
    await page.key('g', { metaKey: true, shiftKey: true });
    add('Cmd+Shift+G: the Session Overview', [HEADER], { shown: shown(page) });
    await page.key('g', { metaKey: true, shiftKey: true });
    add('again: back', [HEADER], { shown: shown(page) });
    await page.key(']', { metaKey: true, shiftKey: true, code: 'BracketRight' });
    add('Cmd+Shift+]: the next session', [HEADER]);
    await page.key('[', { metaKey: true, shiftKey: true, code: 'BracketLeft' });
    add('Cmd+Shift+[: the previous one', [HEADER]);
    await page.key('ArrowDown', { metaKey: true }, '#search-input');
    add('Cmd+Down in the search box moves its cursor, not the session', [HEADER]);
    const handled = new page.w.KeyboardEvent('keydown', { key: 'g', metaKey: true, shiftKey: true, bubbles: true, cancelable: true });
    Object.assign(handled, { _handled: true });
    page.doc.body.dispatchEvent(handled);
    await page.call(() => undefined);
    add('a key a terminal already handled is left alone', [HEADER], { shown: shown(page) });
  },
);

// ======================================================================
// onProjectsChanged
// ======================================================================

scenario(
  'ui-projects-changed',
  () => ({ folders: manyFolders(), tree: TREE() }),
  async (page, add) => {
    await page.emit('onProjectsChanged', 'sessions');
    add('a change: debounced 300 ms', []);
    await page.tick(300);
    add('then the sessions reload', [LIST]);
    await page.emit('onProjectsChanged', 'sessions');
    await page.emit('onProjectsChanged', 'project');
    await page.emit('onProjectsChanged', 'sessions');
    await page.tick(300);
    add('a batch with a project change reloads as a project change, once', []);
    await page.env.click('.sidebar-tab[data-tab="plans"]');
    await page.emit('onProjectsChanged', 'sessions');
    await page.tick(300);
    add('away on Plans: only remembered', []);
    await page.env.click('.sidebar-tab[data-tab="sessions"]');
    add('back on Sessions', [LIST]);
  },
);

// ======================================================================
// Activity, unread and attention (IPC events)
// ======================================================================

scenario(
  'ui-activity',
  () => ({ folders: manyFolders(), active: ['a1', 'b1', 'a2'] }),
  async (page, add) => {
    await page.call((w) => w.openSession(page.sessionOf('a1')));
    add('a1 on screen, b1 and a2 running in the background', [LIST]);
    await page.emit('onTerminalData', 'b1', 'output\r\n');
    add('output from b1', [LIST]);
    await page.emit('onCliBusyState', 'b1', true);
    add('b1 busy', [LIST]);
    await page.emit('onCliSubagentState', 'b1', true);
    add('b1 runs a subagent', [LIST]);
    await page.emit('onCliSubagentState', 'b1', false);
    await page.emit('onCliBusyState', 'b1', false);
    add('b1 done: unread', [LIST]);
    await page.emit('onTerminalNotification', 'a2', 'Claude needs your permission', 'attention');
    add('a2 needs the user', [LIST, HEADER]);
    await page.emit('onTerminalNotification', 'a1', 'Title of the active one', 'title');
    add('a notification of the active session', [HEADER]);
    await page.emit('onWindowVisibility', false);
    await page.emit('onCliBusyState', 'a1', true);
    await page.emit('onCliBusyState', 'a1', false);
    add('the window hidden: the active session finishing is unread too', [LIST]);
    await page.emit('onWindowVisibility', true);
    await page.emit('onRemoteViewing', ['a2']);
    add('a phone looks at a2', [LIST]);
    await page.emit('onRemoteMarkRead', 'b1', true);
    add('the phone marked b1 read', [LIST]);
    await page.emit('onRemoteMarkRead', 'a2', false);
    add('the phone marked a2 unread', [LIST]);
    await page.call((w) => w.markUnread('a1'));
    add('markUnread on a1', [LIST]);
    await page.call((w) => w.clearUnread('a1'));
    await page.call((w) => w.clearNotifications('a2'));
    add('cleared', [LIST]);
  },
);

// ======================================================================
// The status bar
// ======================================================================

scenario(
  'ui-status-activity',
  () => ({ folders: SESSIONS_ONE() }),
  async (page, add) => {
    await page.emit('onStatusUpdate', 'Indexing sessions…', 'progress');
    add('an activity text', [STATUS]);
    await page.emit('onStatusUpdate', 'Indexed 12 sessions', 'done');
    add('done: green, cleared after 3 s', [STATUS]);
    await page.tick(3000);
    add('3 s later', [STATUS]);
    await page.emit('onStatusUpdate', 'Working', '');
    await page.emit('onStatusUpdate', '', '');
    await page.tick(0);
    add('an empty text clears at once', [STATUS]);
  },
);

scenario(
  'ui-updater',
  () => ({ folders: SESSIONS_ONE(), localStorage: { 'update-dismissed': 'available 1.0.0' } }),
  async (page, add) => {
    /**
     * @param {string} phase
     * @param {object} [more]
     */
    const say = (phase, more = {}) => page.emit('onUpdaterEvent', { mode: 'auto', phase, ...more });
    await say('checking');
    add('checking', [STATUS, '#update-toast']);
    await say('current');
    add('up to date, for 3 s', [STATUS]);
    await page.tick(3000);
    await say('failed', { problem: 'GitHub did not answer.' });
    add('failed, for 5 s', [STATUS]);
    await page.tick(5000);
    await say('available', { version: '1.0.0' });
    add('available, but this version was put off: no toast', [STATUS, '#update-toast']);
    await say('available', { version: '2.0.0' });
    add('available: the toast', [STATUS, '#update-toast']);
    await page.env.click('#update-restart-btn');
    add('Download downloads it, and the toast goes', ['#update-toast']);
    await say('downloading', { version: '2.0.0', percent: 42.6 });
    add('downloading', [STATUS]);
    await say('ready', { version: '2.0.0' });
    add('ready: the toast', [STATUS, '#update-toast']);
    await page.env.click('#update-dismiss-btn');
    add('Later hides it and remembers the version', ['#update-toast']);
    await say('ready', { version: '2.0.1' });
    await page.env.click('#update-restart-btn');
    add('Restart installs', ['#update-toast']);
  },
);

const PROCESS_USAGE = {
  platform: 'darwin',
  totalMemBytes: 16e9,
  usedMemBytes: 15.5e9,
  app: { rssBytes: 4e8, processCount: 3 },
  owners: [
    { kind: 'session', id: 'a1', rssBytes: 2.5e9, processCount: 4, processes: [] },
    { kind: 'session', id: 'b1', rssBytes: 3e8, processCount: 1, processes: [] },
    { kind: 'session', id: 'a2', rssBytes: 0, processes: [] },
  ],
  disks: [{ name: 'Macintosh HD', totalBytes: 500e9, freeBytes: 40e9 }],
};

scenario(
  'ui-resources',
  () => ({ folders: manyFolders(), active: ['a1', 'b1'], processUsage: PROCESS_USAGE }),
  async (page, add) => {
    add('RAM and disk in the status bar, the memory on the rows', [STATUS, LIST]);
    page.cfg.processUsage = { ...PROCESS_USAGE, usedMemBytes: 4e9, owners: [{ kind: 'session', id: 'b1', rssBytes: 1.2e9, processes: [] }], disks: [] };
    await page.tick(15000);
    add('15 s later: measured again', [STATUS, LIST]);
    page.cfg.processUsage = new Error('no ps');
    await page.tick(15000);
    add('a failed measurement changes nothing', [STATUS, LIST]);
    await page.setHidden(true);
    page.cfg.processUsage = PROCESS_USAGE;
    await page.tick(15000);
    add('hidden: not measured', [STATUS]);
    await page.setHidden(false);
    add('shown again: measured at once', [STATUS, LIST]);
    await page.env.click('#status-bar-resources');
    add('a click opens the Task Manager', [], { shown: shown(page) });
    await page.env.click('.sidebar-tab[data-tab="sessions"]');
    await page.env.keydown('#status-bar-resources', 'Enter');
    add('Enter too', [], { shown: shown(page) });
  },
);

scenario(
  'ui-quota-gauge',
  () => ({
    folders: SESSIONS_ONE(),
    usage: {
      limits: [
        { kind: 'session', label: 'Current session', percent: 42, reset: 'in 2h' },
        { kind: 'weekly_all', label: 'Week (all models)', percent: 85, reset: 'Mon 9:00' },
        { kind: 'weekly_model', model: 'Opus', label: 'Week (Opus)', percent: 65 },
        { kind: 'weekly_model', label: 'Week (other)', percent: 0 },
      ],
    },
    codexUsage: { session: 12, sessionReset: 'in 4h' },
  }),
  async (page, add) => {
    add('both CLIs: Claude bars from limits, Codex from the flat keys', [STATUS]);
    page.cfg.usage = new Error('signed out');
    page.cfg.codexUsage = { limits: [{ short: '7d', label: 'Weekly', percent: 99 }] };
    await page.emit('onHarnessesChanged');
    add('a CLI switched: the gauge and the list reload; Claude failed, Codex only', [STATUS]);
    page.cfg.codexUsage = {};
    await page.tick(5 * 60 * 1000);
    add('5 min later, nothing to show: the gauge hides', [STATUS]);
    await page.env.click('#status-bar-quota');
    add('a click opens Stats', [], { shown: shown(page) });
  },
);

scenario(
  'ui-status-counts',
  () => ({ folders: manyFolders(), tree: { projects: [project('p1', 'Alpha', '/work/alpha'), project('p2', 'Beta', '/work/beta'), project('p3', 'Old', '/work/old', { status: 'archived' })] }, active: ['a1', 'b1', 'g1'] }),
  async (page, add) => {
    add('running, sessions, folders and active projects', [STATUS]);
  },
);

// ======================================================================
// Timers, settings, relayed calls
// ======================================================================

scenario(
  'ui-time-ago',
  () => ({ folders: manyFolders(), active: ['a1'] }),
  async (page, add) => {
    await page.tick(30000);
    add('30 s later: the times redrawn', [LIST]);
    await page.tick(60 * 60 * 1000);
    add('an hour later (the idle and fast polls ran)', [LIST]);
  },
);

scenario(
  'ui-global-settings-changed',
  () => ({ folders: manyFolders(), settings: { global: { sidebarWidth: 400 } } }),
  async (page, add) => {
    await page.emit('onGlobalSettingsChanged', { settings: { sidebarWidth: 500, visibleSessionCount: 1, sessionMaxAgeDays: 30 }, changed: ['visibleSessionCount', 'sessionMaxAgeDays'] });
    add('another window changed the counts', [LIST], { width: sidebarWidth(page) });
    await page.emit('onGlobalSettingsChanged', { settings: { sidebarWidth: 360 }, changed: ['sidebarWidth'] });
    add('and the width', [LIST], { width: sidebarWidth(page) });
  },
);

scenario(
  'ui-project-window-run',
  () => ({ folders: manyFolders(), tree: TREE(), active: ['a1'] }),
  async (page, add) => {
    await page.emit('onProjectWindowRun', 'showSession', ['a1']);
    add('a project window asks to show a session that is not open', [HEADER]);
    await page.emit('onProjectWindowRun', 'openSession', [page.sessionOf('a1')]);
    add('openSession relayed', [HEADER, '#terminals']);
    await page.emit('onProjectWindowRun', 'launchNewSession', [{ projectPath: '/work/alpha' }, null, { focus: false }]);
    add('launchNewSession relayed', [LIST]);
    await page.emit('onProjectWindowRun', 'deleteEverything', []);
    await page.emit('onProjectWindowRun', 'showSession', 'a1');
    add('an unknown name, or arguments that are not a list: ignored', [HEADER]);
    await page.emit('onOpenSessionAlert', 'a2');
    add('a session alert clicked: the session selected', [HEADER, LIST], { shown: shown(page) });
    await page.emit('onOpenSessionAlert', 'gone');
    add('an alert of an unknown session: nothing', [HEADER]);
  },
);

scenario(
  'ui-window-resize',
  () => ({ folders: SESSIONS_ONE(), active: ['a1'] }),
  async (page, add) => {
    await page.call((w) => w.openSession(page.sessionOf('a1')));
    page.w.dispatchEvent(new page.w.Event('resize'));
    await page.tick(200);
    add('the window resized: the shown terminal refits', [HEADER]);
  },
);

scenario(
  'ui-new-session-shortcut',
  () => ({ folders: SESSIONS_ONE(), tree: TREE() }),
  async (page, add) => {
    await page.call((w) => w.openNewSession({ projectPath: '/work/alpha' }));
    add('openNewSession launches in that project', [LIST, HEADER]);
  },
);

module.exports = { SCENARIOS };
