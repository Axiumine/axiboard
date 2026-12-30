// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's sessions drawer and the "No project" drawer (legacy/projects-view.js, "Sidebar: a
// project's sessions drawer", "Sidebar: sessions that belong to no project" and "Session lists: the
// drawers in the sidebar"): the groupings (time, track, state, launcher), the Pinned group, the
// limits and the "more" buttons, the archived section, empty drawers, the track headings, the nav
// rows of the keyboard shortcut, replacing a drawer's content, picking a project. The legacy
// capture (drawers.capture.test.ts) writes the goldens; the TypeScript twin
// (src/renderer/views/projects/drawers.golden.test.tsx) must match them. Made-up demo data only.
import { EMPTY, HOME, NOW } from './list-world';
import type { Driver, Scenario } from './list-world';
import { need } from '../../need-value';
import { setInnerHtml } from '../../test-dom';
import { dataOf, element, jsonList, jsonOrNull } from '../read';

type Json = Record<string, unknown>;
const ui = (d: Driver): Json => d.world.projectsUi;
const project = (d: Driver, id: string): Json =>
  need(
    d.world.cachedProjectTreeAll.projects.find((p) => p.id === id),
    `project ${id}`,
  );
const ids = (list: unknown): unknown => jsonList(list).map((s) => s.sessionId);
const groupsOf = (groups: unknown): unknown => jsonList(groups).map((g) => ({ key: g.key, title: g.title, color: g.color, ids: ids(g.sessions), plus: g.plus, done: g.done, unlimited: g.unlimited, ordered: g.ordered, track: jsonOrNull(g.track)?.id }));
const launchers = (d: Driver): void => {
  const sessions = jsonList(project(d, 'p3').sessions);
  need(sessions[1]).launchedBy = 'alpha';
  need(sessions[2]).launchedBy = 'beta';
  need(sessions[3]).launchedBy = 'alpha';
};

export const SCENARIOS: Record<string, Scenario> = {
  'group-modes': {
    async run(d) {
      launchers(d);
      ui(d).expandedProjects = { p3: true, p1: true };
      await d.call('renderProjectList');
      await d.settle();
      d.snap('time grouping (the default)', { mode: await d.call('paneGroupMode', null) });
      for (const mode of ['track', 'state', 'launcher']) {
        await d.call('setSessionGroupMode', mode);
        d.snap(`${mode} grouping`, { mode: ui(d).groupMode });
      }
      const groups: Json = {};
      for (const mode of ['time', 'track', 'state', 'launcher']) {
        groups[`blog ${mode}`] = groupsOf(await d.call('groupSessions', project(d, 'p3'), mode));
        groups[`shop ${mode}`] = groupsOf(await d.call('groupSessions', project(d, 'p1'), mode));
      }
      d.snap('the groups as data', groups);
      ui(d).groupMode = 'something else';
      d.snap('an unknown mode is time', { mode: await d.call('paneGroupMode', project(d, 'p1')) });
    },
  },
  'limits-and-archived': {
    async run(d) {
      ui(d).expandedProjects = { p3: true, p1: true };
      await d.call('renderProjectList');
      await d.settle();
      d.snap('the Older group stops at eight; the first project has an archived section');
      await d.click('#proj-drawer-p3 .pane-more');
      d.snap('more of Older', { lists: ui(d).expandedLists });
      await d.call('setSessionGroupMode', 'track');
      d.snap('track grouping: the limit is the page size', { lists: ui(d).expandedLists });
      d.world.visibleSessionCount = 1;
      await d.call('refreshProjectDrawers');
      d.snap('with a limit of one');
      await d.click('#proj-drawer-p1 .pane-more');
      d.snap('more of a track', { lists: ui(d).expandedLists });
    },
  },
  'empty-drawers': {
    async run(d) {
      d.world.cachedProjectTreeAll.projects.push(EMPTY());
      ui(d).expandedProjects = { p8: true };
      await d.call('renderProjectList');
      await d.settle();
      d.snap('a project with no sessions');
      await d.call('setSessionGroupMode', 'track');
      d.snap('track grouping lists the empty track and General', { groups: groupsOf(await d.call('groupSessions', project(d, 'p8'), 'track')) });
      await d.call('setSessionGroupMode', 'state');
      d.snap('state grouping has no groups');
    },
  },
  'track-headings': {
    async run(d) {
      ui(d).expandedProjects = { p1: true, p3: true };
      ui(d).groupMode = 'track';
      await d.call('renderProjectList');
      await d.settle();
      d.snap('track headings with their plus');
      await d.click('#proj-drawer-p1 .pane-sec-plus');
      d.snap('plus of the first track');
      await d.click('#proj-drawer-p3 .pane-sec-plus');
      d.snap('plus of a track of the other project');
      const menu = await d.contextmenu('#proj-drawer-p1 .pane-sec');
      d.snap('right click on a track heading', menu);
      const general = Array.from(d.world.projectsContent.querySelectorAll('#proj-drawer-p1 .pane-sec')).length;
      d.snap('headings', { general });
    },
  },
  'nav-rows': {
    async run(d) {
      ui(d).expandedProjects = { p3: true };
      await d.call('renderProjectList');
      await d.settle();
      const rowIds = (value: unknown): unknown => jsonList(value).map((r) => dataOf(r).sessionId);
      const page = d.world.projectViewer.ownerDocument.createElement('div');
      page.innerHTML = '<div class="pane-session" data-session-id="x1"></div><div class="tcard-session" data-session-id="x2"></div><div class="pane-session"></div>';
      d.world.projectViewer.appendChild(page);
      d.snap('nothing selected: the page rows', { rows: rowIds(await d.call('projectsTabNavRows')) });
      ui(d).working = true;
      ui(d).selectedProjectId = 'p3';
      d.snap('working view: the drawer rows', { rows: rowIds(await d.call('projectsTabNavRows')) });
      ui(d).selectedProjectId = 'p2';
      d.snap('working view of a project whose drawer is closed: the grouping', { rows: rowIds(await d.call('projectsTabNavRows')) });
      ui(d).selectedProjectId = 'missing';
      d.snap('no selected project', { rows: rowIds(await d.call('workingSessionNavRows')) });
      ui(d).working = false;
      d.world.activeSessionId = 'o1';
      d.world.sessionMap.set('o1', need(jsonList(need(d.world.cachedProjects[0]).sessions)[0]));
      d.snap('a session outside every project: the No project list is closed', { rows: rowIds(await d.call('projectsTabNavRows')) });
      await d.click('#proj-sec-other');
      d.snap('and open', { rows: rowIds(await d.call('projectsTabNavRows')) });
      d.world.projectViewer.style.display = '';
      d.snap('with a project page on screen', { rows: rowIds(await d.call('projectsTabNavRows')) });
    },
  },
  'replace-content': {
    async run(d) {
      const doc = d.world.projectsContent.ownerDocument;
      const el = doc.createElement('div');
      el.innerHTML = '<b>same</b>';
      const next = (html: string): HTMLElement => {
        const n = doc.createElement('div');
        setInnerHtml(n, html);
        return n;
      };
      const same = await d.call('replaceDrawerContent', el, next('<b>same</b>'));
      d.snap('nothing changed', { same, html: el.innerHTML });
      const changed = await d.call('replaceDrawerContent', el, next('<i>other</i><u>two</u>'));
      d.snap('changed', { changed, html: el.innerHTML });
      const painted: string[] = [];
      d.world.AppTheme = {
        paint: (target) => {
          painted.push(element(target).innerHTML);
          element(target).insertAdjacentHTML('beforeend', '<s>themed</s>');
        },
      };
      const themed = await d.call('replaceDrawerContent', el, next('<i>other</i><u>two</u>'));
      d.snap('painted with the app theme before the two are compared', { themed, painted, html: el.innerHTML });
    },
  },
  'pure-drawers': {
    async run(d) {
      const shop = project(d, 'p1');
      const at = (days: number): Json => ({ sessionId: `t${days}`, event: NOW - days * 86_400_000 - 1000 });
      d.snap('time buckets', {
        buckets: await Promise.all([0, 0.4, 1, 1.4, 2, 5, 6, 7, 28, 29, 30, 40].map((days) => d.call('timeBucket', at(days), NOW))),
        startOfDay: await d.call('startOfDay', NOW),
      });
      d.snap('track cwd labels', {
        none: await d.call('trackCwdLabel', shop, { cwd: null }),
        outside: await d.call('trackCwdLabel', shop, { cwd: '/elsewhere/lib' }),
        root: await d.call('trackCwdLabel', shop, { cwd: `${HOME}/shop` }),
        inside: await d.call('trackCwdLabel', shop, { cwd: `${HOME}/shop/app/ui` }),
        missing: await d.call('trackCwdLabel', shop, undefined),
      });
      d.snap('the project-less stand-in', { groups: jsonList(await d.call('sessionsWithoutProject')).length });
    },
  },
  'select-project': {
    results: { updateProject: {} },
    async run(d) {
      document_terminals(d);
      d.world.activeSessionId = 'a1';
      d.world.sessionMap.set('a1', need(jsonList(need(jsonList(project(d, 'p1').tracks)[0]).sessions)[0]));
      await d.call('renderProjectList');
      await d.call('selectProject', 'p1');
      d.snap('the open session belongs to the project: it stays', { active: d.world.activeSessionId, ...terminalState(d) });
      await d.call('selectProject', 'p2', { tab: 'git' });
      d.snap('another project: the session and the terminal chrome go', { active: d.world.activeSessionId, selected: ui(d).selectedProjectId, ...terminalState(d) });
      await d.call('selectProject', 'p5');
      d.snap('a project without a tab');
    },
  },
};

function document_terminals(d: Driver): void {
  const doc = d.world.projectsContent.ownerDocument;
  doc.body.insertAdjacentHTML('beforeend', '<div class="terminal-container visible" id="term-a"></div><div class="session-item active" id="item-a"></div><div class="pane-session here" id="pane-a"></div>');
  d.world.terminalHeader.style.display = 'flex';
}
function terminalState(d: Driver): Json {
  const doc = d.world.projectsContent.ownerDocument;
  return {
    visible: doc.getElementById('term-a')?.className,
    item: doc.getElementById('item-a')?.className,
    pane: doc.getElementById('pane-a')?.className,
    header: d.world.terminalHeader.style.display,
  };
}
