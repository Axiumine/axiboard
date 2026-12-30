// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The + and ⋯ on a group's header in the Session Overview
// (session-overview-groups.js; later views/overview/groups): folder, worktree and
// project groups have them, the other kinds of group do not; the menus of ⋯ and
// of a right click, the New session popover and menu, collapsing, and what
// survives a redraw. Driven through the page's globals and DOM events
// (r18a/overview-page.js), so the same scenarios run before and after the
// conversion (test/overview-groups-golden.test.js).
// Goldens: testing/golden/r18b/__goldens__/groups-*.json.
//
// What a module has to keep (found by reading the legacy file):
// 1. decorateOverviewGroupHeader(header, group) is called by the page on every
//    draw of a group's header. The first time it appends, as the header's LAST
//    child, `span.ov-group-actions` holding `button.ov-group-btn.ov-group-new`
//    ("New session", title and aria-label) and `button.ov-group-btn.ov-group-more`
//    ("More"), and adds a contextmenu listener to the header; every time it sets
//    `actions.hidden` and calls placeRepoWebLink(.ov-group-name, path) (path ''
//    for a group that is not a folder) when that function exists.
// 2. The buttons stop the click (the header's own click collapses the group), and
//    read the group the header was last drawn for, not the one it was built for.
// 3. Menu items, in order: New session…, Run project task | Set up project tasks
//    (hint "N running"), Scheduled tasks (hint = count, submenu) | New scheduled
//    task…, Folder settings, a separator, Archive all sessions…, and, for a path
//    matching OV_WORKTREE_PATH, Hide worktree. A project's group opens
//    projectMenuItems(project) itself.
const { loadOverviewPage } = require('../r18a/overview-page');
const { runPage, saved, legacyExists, GOLDENS, must } = require('./common');

/** Whether the legacy script is the one under test (phase A) or the module has replaced it (phase B). */
const legacyGroups = () => legacyExists('session-overview-groups.js');

/** @type {Record<string, import('./types').Scenario>} */
const SCENARIOS = {};

const CARDS = '.ov-cards';

/**
 * The page, grouped as `by`, with eight running sessions (two in each of four folders) and `more` options.
 * @param {import('./types').Golden} golden
 * @param {string} by
 * @param {import('./types').OverviewOptions} [more]
 */
const page = (golden, by, more = {}) =>
  loadOverviewPage(golden, {
    sessions: 8,
    ready: true,
    state: () => 'running',
    localStorage: saved({ group: { by }, layout: { mode: 'grid-down' } }),
    ...more,
  });

/**
 * @param {import('./types').Golden} golden
 * @param {string} by
 * @param {import('./types').OverviewOptions} opts
 * @param {import('./types').Body<import('./types').OverviewPage>} body
 */
const run = (golden, by, opts, body) => runPage(golden, page(golden, by, opts), body, CARDS);

/**
 * What projects-view.js, task-runner.js, schedules.js, sidebar.js, settings-panel.js and repo-web-link.js give the
 * groups: stand-ins that record what they were called with.
 * @param {import('./types').OverviewPage} p the page
 * @param {{ tasks?: string[], running?: Record<string, number>, schedules?: Record<string, string[]>, repoLink?: boolean }} [options]
 */
function standIns(p, options = {}) {
  const { tasks = [], running = {}, schedules = {}, repoLink = true } = options;
  const { w, log } = p;
  w.findProject = (/** @type {string} */ path) => (tasks.includes(path) ? { projectPath: path, folder: path.replace(/\//g, '-'), sessions: [], hasTaskFile: true } : null);
  w.runningTaskCount = (folder) => running[folder.projectPath] || 0;
  w.showTaskPopover = (folder, anchor) => log.push(`showTaskPopover ${folder.projectPath} hasTaskFile=${!!folder.hasTaskFile} anchor ${anchor.className}`);
  w.schedulesForFolder = (/** @type {string} */ path) => schedules[path] || [];
  w.scheduleMenuItems = (list, o) => list.map((label) => ({ label: `${label} @ ${o.cwd}` }));
  w.showScheduleDialog = (o) => log.push(`showScheduleDialog ${JSON.stringify(o)}`);
  w.openSettingsViewer = (/** @type {string} */ kind, /** @type {string} */ path) => log.push(`openSettingsViewer ${kind} ${path}`);
  w.archiveFolderSessions = (/** @type {string} */ path) => log.push(`archiveFolderSessions ${path}`);
  w.hideWorktree = (/** @type {string} */ path) => log.push(`hideWorktree ${path}`);
  w.projectMenuItems = (project) => [{ label: `Rename ${project.name}` }, { label: `Archive ${project.name}` }];
  w.showNewSessionPopover = (folder, /** @type {Element | null | undefined} */ anchor) => log.push(`showNewSessionPopover ${folder.projectPath} sessions=${(folder.sessions || []).length} anchor ${must(anchor).className}`);
  if (repoLink)
    w.placeRepoWebLink = (name, /** @type {string} */ path) => {
      name.dataset.repo = path;
    };
  else w.placeRepoWebLink = undefined;
}

/** A row of a menu: a separator, or its label with its hint and the labels of its submenu. @param {import('./types').MenuItem} item */
function menuLabel(item) {
  if (item.sep) return '-';
  const hint = item.hint ? ` (${item.hint})` : '';
  const submenu = item.submenu ? ` > ${item.submenu.map((s) => s.label).join(', ')}` : '';
  return `${item.label}${hint}${submenu}`;
}

/** The labels of the menu `showContextMenu` was last given. @param {import('./types').OverviewPage} p */
const labels = (p) => (p.w.lastMenu || []).map(menuLabel);

/** The headers on the page: the group's key, its name, count and whether its actions show. @param {import('./types').OverviewPage} p */
const headers = (p) =>
  [...p.doc.querySelectorAll('.ov-group')].map((group) => {
    const header = group.querySelector('.ov-group-header');
    const actions = header && header.querySelector('.ov-group-actions');
    let shown = 'none';
    if (actions) shown = actions.hidden ? 'hidden' : 'shown';
    return `${group.dataset.groupKey} | ${header && header.querySelector('.ov-group-name').textContent} | ${header && header.querySelector('.ov-group-count').textContent} | actions ${shown}${group.classList.contains('collapsed') ? ' | collapsed' : ''}`;
  });

/** The header of the group with this key. @param {import('./types').OverviewPage} p @param {string} key */
const header = (p, key) => p.doc.querySelector(`.ov-group[data-group-key="${key}"] .ov-group-header`);

// ---- Which groups have them ----

SCENARIOS['folder-headers'] = (golden) =>
  run(golden, 'folder', {}, async (p, add) => {
    standIns(p);
    p.w.openSessionOverview();
    await p.env.settle();
    add('grouped by folder: every group with a path has + and ⋯, and asked for its repository link', { headers: headers(p) });
  });

SCENARIOS['project-headers'] = (golden) =>
  run(golden, 'project', {}, async (p, add) => {
    standIns(p);
    p.w.openSessionOverview();
    await p.env.settle();
    add('grouped by project: a project\'s group has + and ⋯, "No project" none; the repository link is asked for with no path', { headers: headers(p) });
  });

SCENARIOS['other-kinds'] = (golden) =>
  run(golden, 'folder', {}, async (p, add) => {
    standIns(p);
    p.w.openSessionOverview();
    await p.env.settle();
    p.snap();
    for (const by of ['cli', 'status', 'pinned', 'period', 'launcher', 'none']) {
      p.w.setOverviewPrefs({ group: { by } });
      await p.env.settle();
      add(`grouped by ${by}: the actions are there and hidden`, { headers: headers(p) });
    }
    p.w.setOverviewPrefs({ group: { by: 'folder' } });
    await p.env.settle();
    add('back to folders: shown again, not added twice', { headers: headers(p), actions: p.doc.querySelectorAll('.ov-group-actions').length });
  });

SCENARIOS['no-repo-link-function'] = (golden) =>
  run(golden, 'folder', {}, async (p, add) => {
    standIns(p, { repoLink: false });
    p.w.openSessionOverview();
    await p.env.settle();
    add('no placeRepoWebLink on the page (repo-web-link.js did not load): the headers are drawn without it', { headers: headers(p) });
  });

// ---- + ----

SCENARIOS['new-in-folder'] = (golden) =>
  run(golden, 'folder', {}, async (p, add) => {
    standIns(p, { tasks: ['/demo/beta'] });
    p.w.openSessionOverview();
    await p.env.settle();
    p.snap();
    header(p, '/demo/alpha').querySelector('.ov-group-new').click();
    add('+ on a folder: the New session popover of its entry in the Sessions lists, under the button');
    header(p, '/demo/beta').querySelector('.ov-group-new').click();
    add('+ on a folder the task runner knows: its own entry');
    p.w.cachedAllProjects = p.w.cachedAllProjects.filter((f) => f.projectPath !== '/demo/gamma');
    header(p, '/demo/gamma').querySelector('.ov-group-new').click();
    add('+ on a folder the lists do not have: an entry made up for it');
    add('the clicks did not collapse any group', { headers: headers(p) });
  });

SCENARIOS['new-in-project'] = (golden) =>
  run(golden, 'project', {}, async (p, add) => {
    standIns(p);
    p.w.openSessionOverview();
    await p.env.settle();
    p.snap();
    header(p, 'p1').querySelector('.ov-group-new').click();
    add('+ on a project: its New session menu under the button', { labels: labels(p) });
    p.w.findTreeProject = () => null;
    header(p, 'p2').querySelector('.ov-group-new').click();
    add('a project the page does not know any more: nothing opens');
    p.w.findTreeProject = (/** @type {string} */ id) => p.w.cachedProjectTreeAll.projects.find((x) => x.id === id) || null;
    header(p, '__no-project__').querySelector('.ov-group-new').click();
    add('+ of a group that has none (its button is hidden but clickable here): nothing');
  });

SCENARIOS['new-session-shows'] = (golden) =>
  run(golden, 'folder', {}, async (p, add) => {
    const { w, env } = p;
    standIns(p);
    w.showNewSessionPopover = (folder) => {
      w.launchNewSession(folder, { runtime: 'claude' });
    };
    w.openSessionOverview();
    await env.settle();
    p.snap();
    header(p, '/demo/gamma').querySelector('.ov-group-new').click();
    await env.settle();
    await env.tick(50);
    add("a session started from a group's +: it shows in its group, in focus", { headers: headers(p) });
  });

// ---- ⋯ and the right click ----

SCENARIOS['menu-folder'] = (golden) =>
  run(golden, 'folder', {}, async (p, add) => {
    standIns(p);
    p.w.openSessionOverview();
    await p.env.settle();
    p.snap();
    header(p, '/demo/alpha').querySelector('.ov-group-more').click();
    add('⋯ on a folder with no task file and no schedule', { labels: labels(p) });
    const run1 = (/** @type {string} */ label) => {
      must(p.w.lastMenu.find((i) => i.label === label)).onClick();
    };
    run1('New session…');
    run1('Set up project tasks');
    run1('New scheduled task…');
    run1('Folder settings');
    run1('Archive all sessions…');
    add("each item's action, in the folder's name");
  });

SCENARIOS['menu-folder-tasks'] = (golden) =>
  run(golden, 'folder', {}, async (p, add) => {
    standIns(p, { tasks: ['/demo/beta'], running: { '/demo/beta': 2 }, schedules: { '/demo/beta': ['Nightly', 'Weekly'] } });
    p.w.openSessionOverview();
    await p.env.settle();
    p.snap();
    header(p, '/demo/beta').querySelector('.ov-group-more').click();
    add('⋯ on a folder with a task file, two tasks running and two schedules', { labels: labels(p) });
    const run1 = (/** @type {string} */ label) => {
      must(p.w.lastMenu.find((i) => i.label === label)).onClick();
    };
    run1('Run project task');
    add('Run project task: the task popover under the ⋯');
    standIns(p, { tasks: ['/demo/beta'], running: {}, schedules: {} });
    header(p, '/demo/beta').querySelector('.ov-group-more').click();
    add('no task running, no schedule left', { labels: labels(p) });
  });

SCENARIOS['menu-worktree'] = (golden) =>
  run(golden, 'folder', {}, async (p, add) => {
    standIns(p);
    p.w.openSessionOverview();
    await p.env.settle();
    p.snap();
    const key = '/demo/alpha/.claude/worktrees/spike';
    header(p, key).querySelector('.ov-group-more').click();
    add("⋯ on a worktree's group: Hide worktree last", { labels: labels(p) });
    must(p.w.lastMenu.find((i) => i.label === 'Hide worktree')).onClick();
    add('Hide worktree');
  });

SCENARIOS['menu-project'] = (golden) =>
  run(golden, 'project', {}, async (p, add) => {
    standIns(p);
    p.w.openSessionOverview();
    await p.env.settle();
    p.snap();
    header(p, 'p1').querySelector('.ov-group-more').click();
    add("⋯ on a project: the project's own menu", { labels: labels(p) });
    p.w.findTreeProject = () => null;
    header(p, 'p2').querySelector('.ov-group-more').click();
    add('a project the page does not know any more: an empty menu', { labels: labels(p) });
  });

SCENARIOS['context-menu'] = (golden) =>
  run(golden, 'folder', {}, async (p, add) => {
    standIns(p);
    p.w.openSessionOverview();
    await p.env.settle();
    p.snap();
    const menu = (/** @type {Element} */ el, /** @type {object} */ at = { clientX: 40, clientY: 60 }) => {
      const event = new p.w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, ...at });
      el.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const prevented = menu(header(p, '/demo/beta'));
    add("right click on a folder's header: the same menu as ⋯, at the pointer", { prevented, labels: labels(p) });
    p.w.setOverviewPrefs({ group: { by: 'cli' } });
    await p.env.settle();
    p.snap();
    const other = menu(p.doc.querySelector('.ov-group-header'));
    add('right click on a header of a group with no actions: no menu, the click is left alone', { prevented: other });
  });

// ---- Collapsing, counts, persistence ----

SCENARIOS['collapse'] = (golden) =>
  run(golden, 'folder', {}, async (p, add) => {
    const { w, env } = p;
    standIns(p);
    w.openSessionOverview();
    await env.settle();
    add('four groups of two', { headers: headers(p) });
    header(p, '/demo/alpha').click();
    await env.settle();
    add("a header's click collapses its group (the count stays, the actions too)", { headers: headers(p) });
    header(p, '/demo/beta').click();
    await env.settle();
    add('another', { headers: headers(p) });
    header(p, '/demo/alpha').querySelector('.ov-group-more').click();
    add('⋯ on a collapsed group still opens its menu, and the group stays collapsed', { headers: headers(p), labels: labels(p) });
    header(p, '/demo/alpha').click();
    await env.settle();
    add('expanded again', { headers: headers(p) });
    w.setOverviewPrefs({ group: { by: 'project', collapsed: ['p2'] } });
    await env.settle();
    add("another grouping: the saved collapsed keys are the groups' keys", { headers: headers(p) });
  });

SCENARIOS['redraw'] = (golden) =>
  run(golden, 'folder', {}, async (p, add) => {
    const { w, env, ids } = p;
    standIns(p);
    w.openSessionOverview();
    await env.settle();
    p.snap();
    const first = header(p, '/demo/alpha');
    const actions = first.querySelector('.ov-group-actions');
    must(w.sessionMap.get(must(ids[0]))).name = 'Renamed';
    w.refreshSessionOverview();
    await env.settle();
    add('a redraw: the header and its actions are the same elements, drawn again', { sameHeader: header(p, '/demo/alpha') === first, sameActions: header(p, '/demo/alpha').querySelector('.ov-group-actions') === actions, count: header(p, '/demo/alpha').querySelectorAll('.ov-group-actions').length });
    const born = w.__makeSession(20, { projectPath: '/demo/delta', name: 'In a new folder' });
    w.sessionMap.set(born.sessionId, born);
    w.__openTerminal(born.sessionId, born);
    w.activePtyIds.add(born.sessionId);
    w.__syncFolders();
    await env.settle();
    add('a new folder: a new group with its own header', { headers: headers(p) });
    header(p, '/demo/delta').querySelector('.ov-group-new').click();
    add('its + opens the popover of its own folder');
    p.w.setOverviewPrefs({ group: { by: 'project' } });
    await env.settle();
    add("regrouped by project: the + is a project's, from the group the header was last drawn for");
    header(p, 'p1').querySelector('.ov-group-new').click();
    add("+ of a project's group", { labels: labels(p) });
  });

SCENARIOS['unmount'] = (golden) =>
  run(golden, 'folder', {}, async (p, add) => {
    const { w, env } = p;
    standIns(p);
    w.openSessionOverview();
    await env.settle();
    p.snap();
    const old = header(p, '/demo/alpha');
    w.closeSessionOverview('page');
    w.openSessionOverview();
    await env.settle();
    add('the page closed and opened again: headers drawn anew, each with its actions once', { headers: headers(p), actions: p.doc.querySelectorAll('.ov-group-actions').length, sameHeader: header(p, '/demo/alpha') === old });
    old.querySelector('.ov-group-more').click();
    add('a header of the page that closed: its ⋯ still opens a menu (the group it was last drawn for)', { labels: labels(p) });
  });

module.exports = { SCENARIOS, GOLDENS, legacyGroups };
