// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's project list (legacy/projects-view.js, "Sidebar: the project list", "Sidebar: a
// project's sessions drawer" and "Sidebar: sessions that belong to no project"): the sections and
// their rows, the second line, the star, the toggles, the search results, the "No project" folder
// list, the task badge, selecting a project, the keyboard rows. Scenarios are written once against
// an abstract Driver: the legacy capture (list.capture.test.ts) runs them on the extracted legacy
// code and writes the goldens; the TypeScript twin (src/renderer/views/projects/list.golden.test.tsx)
// runs the same steps and must match them. Made-up demo data only.
import { BLOG, HOME, NAP, NOW, SHOP, WOKE, WEB } from './list-world';
import type { Driver, Scenario } from './list-world';
import { need } from '../../need-value';
import { textOf } from '../../../shared/src/text-of';
import { dataOf, element, json, jsonList } from '../read';

type Json = Record<string, unknown>;
const ui = (d: Driver): Json => d.world.projectsUi;
const tree = (d: Driver): Json[] => d.world.cachedProjectTreeAll.projects;
const project = (d: Driver, id: string): Json =>
  need(
    tree(d).find((p) => p.id === id),
    `project ${id}`,
  );
const search = (d: Driver, ids: string[]): void => {
  d.world.searchMatchIds = new Set(ids);
  d.world.searchInput.value = 'demo';
};
const rows = (d: Driver): string[] => Array.from(d.world.projectsContent.querySelectorAll('.proj-row')).map((el) => String(dataOf(el).projectId));

export const SCENARIOS: Record<string, Scenario> = {
  'render-sections': {
    async run(d) {
      await d.call('renderProjectList');
      d.snap('first render, plan files still unread', { searchShown: ui(d).searchShown, snoozedKey: ui(d).snoozedKey });
      await d.settle();
      d.snap('after the plan files are read');
      await d.click('#proj-sec-done');
      d.snap('done shelf open', { doneOpen: ui(d).doneOpen });
      await d.click('#proj-sec-snoozed');
      d.snap('snoozed shelf open', { snoozedOpen: ui(d).snoozedOpen });
      await d.click('#proj-sec-done');
      d.snap('done shelf closed again');
      await d.click('#proj-new-btn');
      d.snap('new project button');
    },
  },
  'render-empty': {
    async run(d) {
      d.world.cachedProjectTree.projects = [];
      d.world.cachedProjectTreeAll.projects = [];
      d.world.cachedProjects = [];
      d.world.cachedAllProjects = [];
      await d.call('renderProjectList');
      d.snap('no projects');
      d.world.searchMatchIds = new Set();
      await d.call('renderProjectList');
      d.snap('nothing matches the search');
    },
  },
  'render-woke-and-archived-tree': {
    async run(d) {
      d.world.cachedProjectTree.projects.push(WOKE());
      await d.call('renderProjectList');
      await d.settle();
      d.snap('a project that woke', { rows: rows(d) });
      d.world.showArchived = true;
      d.world.cachedProjectTreeAll = { projects: [...d.world.cachedProjectTreeAll.projects, { ...WEB(), id: 'p7', name: 'Archived web', starred: false }] };
      await d.call('renderProjectList');
      d.snap('the tree with the archived', { rows: rows(d) });
    },
  },
  'drawer-toggle': {
    async run(d) {
      await d.call('renderProjectList');
      await d.settle();
      await d.click('#proj-p1 .proj-expand');
      d.snap('drawer of the first project open', { expanded: ui(d).expandedProjects });
      await d.click('#proj-p3 .proj-expand');
      d.snap('two drawers open');
      await d.click('#proj-p1 .proj-expand');
      d.snap('first drawer closed', { expanded: ui(d).expandedProjects });
      await d.call('toggleProjectDrawer', 'missing');
      d.snap('an unknown project toggles its flag only', { expanded: ui(d).expandedProjects });
      await d.call('refreshProjectDrawer', 'p3');
      await d.call('refreshProjectDrawer', 'nope');
      d.snap('refresh of one drawer and of an unknown one');
    },
  },
  'row-click-selects': {
    async run(d) {
      d.world.activeSessionId = 'a3';
      d.world.sessionMap.set('a3', need(jsonList(project(d, 'p1').sessions)[0]));
      await d.call('renderProjectList');
      await d.click('#proj-p2');
      d.snap('click on another project drops the open session', { selected: ui(d).selectedProjectId, active: d.world.activeSessionId });
      await d.click('#proj-p2 .proj-name');
      d.snap('click on the same project again', { selected: ui(d).selectedProjectId });
      await d.call('selectProject', 'p3', { tab: 'plan' });
      d.snap('selectProject with a tab', { selected: ui(d).selectedProjectId });
    },
  },
  'row-click-woke-opens': {
    async run(d) {
      d.world.cachedProjectTree.projects.push(WOKE());
      await d.call('renderProjectList');
      await d.click('#proj-p6');
      d.snap('opening a woken project ends the snooze', { snoozedUntil: project(d, 'p6').snoozedUntil });
    },
  },
  'row-buttons': {
    results: { updateProject: {} },
    async run(d) {
      await d.call('renderProjectList');
      const first = await d.contextmenu('#proj-p1');
      d.snap('right click on a row', first);
      await d.click('#proj-p3 .proj-new');
      d.snap('plus opens the new session menu');
      await d.click('#proj-p3 .proj-mark-btn');
      d.snap('mark button chooses the icon');
      await d.click('#proj-p3 .proj-star');
      d.snap('star: the row moves at once, then main keeps it', { starred: project(d, 'p3').starred });
      await d.click('#proj-p3 .proj-star');
      d.snap('star again');
    },
  },
  'star-error': {
    results: { updateProject: { error: 'Cannot save' } },
    async run(d) {
      await d.call('renderProjectList');
      await d.click('#proj-p3 .proj-star');
      d.snap('the star comes back when main refuses', { starred: project(d, 'p3').starred });
    },
  },
  'search-results': {
    async run(d) {
      search(d, ['a1', 'b1', 'c15', 'o1', 'o3']);
      await d.call('renderProjectList');
      await d.settle();
      d.snap('search: projects found, their sessions under them, the No project list open', { searchShown: jsonList(ui(d).searchShown).map((s) => s.sessionId) });
      const session = await d.contextmenu('.proj-search-session');
      d.snap('right click on a found session', session);
      await d.click('.proj-search-session');
      d.snap('click on a found session');
      await d.click('.proj-search-exclude');
      d.snap('leave a session out of the search');
      await d.click('#proj-p2 .proj-exclude-btn');
      d.snap('leave a project out of the search');
      await d.click('#proj-p1 .proj-expand');
      d.snap('a chevron during a search overrides the search', { override: ui(d).searchDrawerOverride });
      d.world.searchExcluded.projects.add('p2');
      d.world.searchExcluded.sessions.add('c15');
      await d.call('renderProjectList');
      d.snap('with exclusions');
      d.world.searchMatchIds = null;
      await d.call('renderProjectList');
      d.snap('search ended: the override is forgotten', { override: ui(d).searchDrawerOverride });
    },
  },
  'other-sessions': {
    async run(d) {
      await d.call('renderProjectList');
      d.snap('No project row closed');
      await d.click('#proj-sec-other');
      d.snap('No project list open', { open: ui(d).otherOpen });
      await d.click('#proj-drawer-other .pane-sec--folder');
      d.snap('a folder toggled', { folders: ui(d).otherFolders });
      await d.click('#proj-drawer-other .pane-sec-plus');
      d.snap('plus of a folder');
      await d.click('#proj-drawer-other .pane-more');
      d.snap('more sessions of a long folder', { lists: ui(d).expandedLists });
      d.world.showArchived = true;
      await d.call('refreshProjectDrawers');
      d.snap('with archived shown');
      await d.click('#proj-sec-other');
      d.snap('closed again');
    },
  },
  'other-sessions-pure': {
    async run(d) {
      const groups = jsonList(await d.call('sessionsWithoutProject'));
      d.snap('groups without a search', { folders: groups.map((g) => [json(g.folder).projectPath, jsonList(g.sessions).map((s) => s.sessionId)]) });
      search(d, ['o2', 'a1']);
      const found = jsonList(await d.call('sessionsWithoutProject'));
      d.snap('groups with a search', { folders: found.map((g) => [json(g.folder).projectPath, jsonList(g.sessions).map((s) => s.sessionId)]), open: await d.call('otherSessionsOpen') });
      ui(d).searchDrawerOverride = new Map([['other', false]]);
      d.snap('the override closes it', { open: await d.call('otherSessionsOpen') });
      d.world.searchMatchIds = null;
      const folders = d.world.cachedProjects as Json[];
      const rowsOf = (i: number): Json[] => jsonList(need(folders[i]).sessions);
      const byAge = { loose: await d.call('otherFolderOpen', folders[0], rowsOf(0)), stale: await d.call('otherFolderOpen', folders[1], rowsOf(1)) };
      d.world.searchMatchIds = new Set();
      d.snap('folders open by age', { ...byAge, searching: await d.call('otherFolderOpen', folders[1], rowsOf(1)) });
      d.world.searchMatchIds = null;
      ui(d).otherFolders = { [`${HOME}/stale`]: true, [`${HOME}/loose`]: false };
      d.snap('a chosen state wins', { loose: await d.call('otherFolderOpen', folders[0], rowsOf(0)), stale: await d.call('otherFolderOpen', folders[1], rowsOf(1)) });
      await d.call('toggleOtherSessions');
      d.snap('toggle', { otherOpen: ui(d).otherOpen });
    },
  },
  'task-indicators': {
    async run(d) {
      d.world.tasksRunning = { p1: 2, p2: 1 };
      await d.call('renderProjectList');
      d.snap('two projects run tasks');
      d.world.tasksRunning = { p1: 0, p2: 1 };
      await d.call('updateProjectTaskIndicators', `${HOME}/shop`);
      d.snap('the first stops: only its row is updated');
      d.world.tasksRunning = { p1: 1, p2: 0 };
      await d.call('updateProjectTaskIndicators', `${HOME}/shop.worktrees/feat`);
      d.snap('a folder attached to the first project');
      await d.call('updateProjectTaskIndicators', `${HOME}/elsewhere`);
      d.snap('a path of no project changes nothing');
    },
  },
  'counts-loading': {
    async run(d) {
      await d.call('renderProjectList');
      d.snap('plan and todo counts unread');
      await d.call('refreshProjectCounts', 'p1');
      d.snap('refresh of a project whose files are still unread');
      await d.settle();
      d.snap('files read');
      d.world.files['p1/plan-tracker.md'] = '## [x] Phase 1: A\n## [x] Phase 2: B\n';
      d.world.files['p1/todos.md'] = '';
      await d.call('refreshProjectCounts', 'p1');
      d.snap('counts changed');
      await d.call('refreshProjectCounts', 'unknown');
      d.snap('unknown project');
    },
  },
  'pure-rows': {
    async run(d) {
      const shop = project(d, 'p1');
      const nap = project(d, 'p4');
      d.world.files['p1/plan-tracker.md'] = '## [x] Phase 1: One\n- [x] a\n\n## Phase 2: Two\n- [ ] b\n';
      d.world.files['p1/todos.md'] = '- [ ] a\n- [x] b\n- [ ] c\n';
      const woke = WOKE();
      d.snap('numbers of rows', {
        sort: [await d.call('projectSortTime', shop), await d.call('projectSortTime', nap), await d.call('projectSortTime', woke), await d.call('projectSortTime', { id: 'x', sessions: [], lastActivity: '2025-12-25T00:00:00Z' }), await d.call('projectSortTime', { id: 'y', sessions: [], modified: 'garbage' })],
        stats: await d.call('projectRowStats', shop),
        statsUnread: await d.call('projectRowStats', nap),
        tail: [await d.call('projectSublineTail', shop), await d.call('projectSublineTail', nap), await d.call('projectSublineTail', woke), await d.call('projectSublineTail', project(d, 'p2')), await d.call('projectSublineTail', { id: 'z', sessions: [] })],
        subline: await d.call('projectSubline', shop),
        html: await d.call('projectSublineHtml', shop),
        star: [await d.call('projectStarHtml', shop), await d.call('projectStarHtml', nap)],
        drawerStats: await d.call('projectDrawerStats', shop),
      });
      const all = tree(d).concat([WOKE()]);
      const groups = json(await d.call('projectListGroups', all, { isSnoozed: (p: Json) => !!p.snoozedUntil && Date.parse(textOf(p.snoozedUntil)) > NOW, sortTime: (p: Json) => Number(jsonList(p.sessions)[0]?.event || 0) }));
      d.snap('the sections', Object.fromEntries(Object.entries(groups).map(([key, list]) => [key, jsonList(list).map((p) => p.id)])));
      d.world.searchMatchIds = new Set(['c1', 'a4']);
      d.snap('search matches of a project', {
        blog: jsonList(await d.call('projectSearchMatches', project(d, 'p3'))).map((s) => s.sessionId),
        shop: jsonList(await d.call('projectSearchMatches', shop)).map((s) => s.sessionId),
        openDuringSearch: await d.call('projectDrawerOpen', shop),
      });
      d.world.searchMatchIds = null;
      ui(d).expandedProjects = { p1: true };
      d.snap('drawer open flag', { shop: await d.call('projectDrawerOpen', shop), blog: await d.call('projectDrawerOpen', project(d, 'p3')) });
    },
  },
  'row-and-side-builders': {
    async run(d) {
      d.world.tasksRunning = { p3: 1 };
      const html = (value: unknown): unknown => element(value).outerHTML;
      d.snap('built rows', {
        shop: html(await d.call('buildProjectRow', project(d, 'p1'))),
        blog: html(await d.call('buildProjectRow', project(d, 'p3'))),
        woke: html(await d.call('buildProjectRow', WOKE())),
      });
      d.world.searchMatchIds = new Set(['c15']);
      d.snap('with a search a row has its exclude button', { blog: html(await d.call('buildProjectRow', project(d, 'p3'))) });
      const blog = project(d, 'p3');
      d.snap('a search session row', { row: html(await d.call('buildSearchSessionRow', blog, jsonList(blog.sessions)[14])) });
      const row = document_row(d);
      await d.call('syncProjectSide', row, blog, 'running');
      await d.call('syncProjectSide', row, blog, 'ready');
      d.snap('side of a row', { has: row.querySelector('.proj-side')?.className });
    },
  },
  'group-select': {
    async run(d) {
      d.snap('the combo shows the mode of the page at load', { value: document_select(d).value });
      await d.change('#projects-group-select', 'track');
      d.snap('changed to track', { mode: ui(d).groupMode });
      await d.call('setSessionGroupMode', 'nonsense');
      d.snap('a mode that does not exist is ignored', { mode: ui(d).groupMode });
      await d.call('setSessionGroupMode', 'launcher');
      d.snap('set by code', { mode: ui(d).groupMode, select: document_select(d).value });
    },
  },
  // Added by D1 (captured on the morphdom list, before the React one): a refresh keeps the focused
  // button and an open drawer, with its rows when nothing in them changed.
  'focus-kept': {
    async run(d) {
      await d.call('renderProjectList');
      await d.settle();
      const star = element(d.world.projectsContent.querySelector('#proj-p1 .proj-star'));
      star.focus();
      d.snap('the star of a row has the focus', { focused: focused(d) });
      rename(d, 'p1', 'Shop again');
      await d.call('renderProjectList');
      d.snap('the row is renamed: the star keeps the focus', { focused: focused(d), same: active(d) === star });
      await d.click('#proj-p3 .proj-expand');
      d.snap('a drawer opens below', { focused: focused(d), same: active(d) === star });
      const plus = element(d.world.projectsContent.querySelector('#proj-p3 .proj-new'));
      plus.focus();
      rename(d, 'p3', 'Blog again');
      await d.call('refreshProjectDrawers');
      await d.call('renderProjectList');
      d.snap('the + of another row', { focused: focused(d), same: active(d) === plus });
      const button = element(d.world.projectsContent.querySelector('#proj-new-btn'));
      button.focus();
      ui(d).doneOpen = true;
      await d.call('renderProjectList');
      d.snap('the toolbar button, with the Done shelf opened', { focused: focused(d), same: active(d) === button });
    },
  },
  'drawer-kept': {
    async run(d) {
      ui(d).expandedProjects = { p1: true };
      await d.call('renderProjectList');
      await d.settle();
      const drawer = element(d.world.projectsContent.querySelector('#proj-drawer-p1'));
      const row = element(drawer.querySelector('.pane-session'));
      const archive = element(row.querySelector('.pane-row-archive'));
      archive.focus();
      d.snap('a drawer, its first row focused', { focused: focused(d) });
      await d.call('renderProjectList');
      d.snap('the list again: the same drawer and rows', { drawer: drawerOf(d, 'p1') === drawer, row: drawer.querySelector('.pane-session') === row, same: active(d) === archive });
      await d.call('refreshProjectDrawer', 'p1');
      await d.call('refreshProjectDrawers');
      d.snap('its drawer refreshed with nothing new', { drawer: drawerOf(d, 'p1') === drawer, row: drawer.querySelector('.pane-session') === row, same: active(d) === archive });
      rename(d, 'p1', 'Shop again');
      d.world.running.add('a4');
      await d.call('renderProjectList');
      d.snap('the row changes, the drawer stays', { drawer: drawerOf(d, 'p1') === drawer });
      for (const copy of copies(d, 'p1')) jsonList(copy.sessions).push({ sessionId: 'a9', event: NOW - 1000, projectId: 'p1' });
      await d.call('refreshProjectDrawer', 'p1');
      d.snap('a new session in the drawer', { drawer: drawerOf(d, 'p1') === drawer });
      await d.click('#proj-p2 .proj-expand');
      d.snap('another drawer opens above', { drawer: drawerOf(d, 'p1') === drawer });
    },
  },
};

function copies(d: Driver, id: string): Json[] {
  return [d.world.cachedProjectTree, d.world.cachedProjectTreeAll].map((t) => t.projects.find((p) => p.id === id)).filter((p, i, all): p is Json => !!p && all.indexOf(p) === i);
}
function rename(d: Driver, id: string, name: string): void {
  for (const copy of copies(d, id)) copy.name = name;
}
function active(d: Driver): Element | null {
  return d.world.projectsContent.ownerDocument.activeElement;
}
function focused(d: Driver): Json | null {
  const el = active(d);
  if (!el || el === el.ownerDocument.body) return null;
  const holder = el.closest('[data-session-id], [data-project-id], [id]');
  return { tag: el.localName, className: el.className, in: holder ? holder.id || dataOf(holder).sessionId || null : null };
}
function drawerOf(d: Driver, id: string): Element | null {
  return d.world.projectsContent.querySelector(`#proj-drawer-${id}`);
}
function document_row(d: Driver): Element {
  const row = d.world.projectsContent.ownerDocument.createElement('div');
  row.innerHTML = '<span class="proj-side"><span class="proj-status"></span></span>';
  return row;
}
const isSelect = (el: HTMLElement): el is HTMLSelectElement => el.localName === 'select';
function document_select(d: Driver): HTMLSelectElement {
  const found = element(d.world.projectsContent.ownerDocument.getElementById('projects-group-select'));
  if (!isSelect(found)) throw new TypeError('the group select is not a select');
  return found;
}

export { SHOP, BLOG, NAP };
