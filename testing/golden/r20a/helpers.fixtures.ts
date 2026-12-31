// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Projects view's helpers (legacy/projects-view.js, from the top of the file up to the
// sidebar's project list; legacy/session-launches.js is part of them): navigation state, the
// project tree helpers, identity (marks, colours), a session row with its hover preview, and the
// status dots. Scenarios are written once against an abstract Driver: the legacy capture
// (helpers.capture.test.ts) runs them on the legacy block and writes the goldens; the
// TypeScript twin (src/renderer/views/projects/helpers.golden.test.tsx) runs the same steps and
// must match them.
//
// The helpers read many globals of the other legacy scripts. A World stands in for all of them
// (plain functions that record what they were asked, plain state), the same object on both
// sides: on the legacy side its members become window globals, on the twin side it is the
// environment the helpers are built over. Made-up demo data only.
/// <reference lib="dom" />

import type { World, Scenario } from './helpers-types';
import type { Json } from './helpers-world';
import { demoTree, workingTree, isPageElement, nodeName, plainValue, OPTIONAL, project, session } from './helpers-world';
import { jsonList, jsonOrNull } from '../read';
import { TREE_SCENARIOS } from './helpers-tree.fixtures';
import { STATUS_SCENARIOS } from './helpers-status.fixtures';
export { plainValue, GLOBAL_NAMES, NOW, PAGE_BODY } from './helpers-world';

/** The page both sides run in: the two elements projects-view.js looks up when it loads. */
export type { Consts, Driver, Scenario, Started, World } from './helpers-types';

/** The state a scenario starts from: the same on both sides. */
export function createWorld(document: Document): World {
  const effects: unknown[] = [];
  const record = (entry: Json): void => {
    effects.push(entry);
  };
  const all = demoTree();
  const sessionMap = new Map<string, Json>();
  const collect = (list: Json[]): void => {
    for (const s of list) sessionMap.set(String(s.sessionId), s);
  };
  for (const p of all.projects) {
    collect(jsonList(p.sessions));
    for (const t of jsonList(p.tracks || [])) collect(jsonList(t.sessions));
  }
  const world: World = {
    effects,
    omit: new Set(),
    running: new Set(['s1']),
    stopped: new Set(),
    dismissible: new Set(),
    woke: new Set(),
    schedules: {},
    cachedProjectTree: workingTree(all),
    cachedProjectTreeAll: all,
    showArchived: false,
    searchMatchIds: null,
    activeSessionId: null,
    activePtyIds: new Set(['s1']),
    attentionSessions: new Set(),
    responseReadySessions: new Set(),
    sessionBusyState: new Map(),
    sessionSubagentState: new Map(),
    openSessions: new Map(),
    tasksByPath: new Map(),
    sidebarBridge: undefined,
    sessionMap,
    refreshProjectViews: (options: unknown) => record({ refreshProjectViews: options }),
    noteScreen: () => record({ noteScreen: true }),
    stoppedSessionShown: (id: string) => world.stopped.has(id),
    showStoppedSession: (s: Json) => record({ showStoppedSession: s.sessionId }),
    showSession: (id: string) => record({ showSession: id }),
    schedulesForProject: (p: Json) => world.schedules[String(p.id)] || [],
    scheduleChipHtml: (s: Json) => `<span class="sched-chip">${String(s.scheduleId)}</span>`,
    resolveDefaultSessionOptions: (target: Json) => {
      record({ resolveDefaultSessionOptions: target });
      return Promise.resolve({ runtime: 'claude', permissionMode: 'default' });
    },
    launchNewSession: (target: Json, options: Json) => record({ launchNewSession: { target, options } }),
    showNewSessionMenu: (p: Json, t: Json | null, anchor: unknown) => record({ showNewSessionMenu: { project: p.id, track: t ? t.id : null, anchor: isPageElement(anchor) ? nodeName(anchor) : anchor } }),
    isSessionRunning: (id: string) => world.running.has(id),
    sessionEventTime: (s: Json) => Number(s.eventTime ?? s.modified ?? 0),
    projectWokeAt: (p: Json) => world.woke.has(String(p.id)),
    syncProjectSide: (row: Element, p: Json, state: string) => record({ syncProjectSide: [nodeName(row), p.id, state] }),
    applyProjectSubline: (row: Element, p: Json) => record({ applyProjectSubline: [nodeName(row), p.id] }),
    refreshProjectDrawers: () => record({ refreshProjectDrawers: true }),
    projectSnoozedKey: (projects: Json[]) => projects.map((p) => p.id).join(','),
    renderProjectList: () => record({ renderProjectList: true }),
    refreshSessionsBar: () => record({ refreshSessionsBar: true }),
    forgetTerminalHistory: (id: string) => record({ forgetTerminalHistory: id }),
    isDismissibleSession: (id: string) => world.dismissible.has(id),
    dismissSession: (id: string) => record({ dismissSession: id }),
    forkSessionInPlace: (s: Json) => record({ forkSessionInPlace: s.sessionId }),
    toggleSessionStar: (s: Json) => record({ toggleSessionStar: s.sessionId }),
    sessionStarColor: (s: Json) => `#c0${String(s.sessionId).length}0ff`,
    starIconSvg: (filled: boolean, size: number) => `<svg class="star" data-filled="${filled}" width="${size}"></svg>`,
    sessionMemoryElement: (id: string) => {
      const el = document.createElement('span');
      el.className = 'pane-ram';
      el.dataset.id = id;
      return el;
    },
    paintSessionMemory: (el: HTMLElement) => {
      el.textContent = '120 MB';
      record({ paintSessionMemory: el.dataset.id });
    },
    selectSession: (s: Json) => record({ selectSession: s.sessionId }),
    showContextMenu: (items: unknown, position: unknown) => record({ showContextMenu: { items: plainValue(items), position } }),
    sessionMenuItems: (s: Json) => [{ label: 'Open', sessionId: s.sessionId }],
    renderJsonlText: (text: string) => `<p class="jsonl">${text.toUpperCase()}</p>`,
    pollActiveSessions: () => record({ pollActiveSessions: true }),
    loadProjects: () => record({ loadProjects: true }),
    openFileInWindow: (file: string) => record({ openFileInWindow: file }),
  };
  // A member the scenario omitted is absent, as a function that is not defined yet.
  for (const name of OPTIONAL) {
    const fn = world[name];
    Object.defineProperty(world, name, { get: () => (world.omit.has(name) ? undefined : fn), configurable: true, enumerable: true });
  }
  return world;
}

export const SCENARIOS: Record<string, Scenario> = {
  // --- projectsUi and its storage ---
  'state-defaults': {
    run(d) {
      d.snap('fresh', { ui: plainValue(d.consts.projectsUi) });
      d.snap(
        'constants',
        plainValue({
          tabs: d.consts.PROJECT_WORKSPACE_TABS,
          plan: d.consts.PLAN_TABS,
          order: d.consts.GROUP_STATE_ORDER,
          labels: d.consts.GROUP_STATE_LABEL,
          dots: d.consts.PROJECT_DOT_STATES,
        }),
      );
      return Promise.resolve();
    },
  },
  'state-from-storage': {
    sessionStorage: { 'projects.selected': 'p1', 'projects.track': '{"p1":"t1"}', 'projects.archivedOpen': '{"pane:p1":true}' },
    localStorage: { 'projects.groupMode': 'state', 'projects.expanded': '{"p1":true,"p2":false}', 'projects.otherOpen': '1' },
    run(d) {
      d.snap('seeded', { ui: plainValue(d.consts.projectsUi) });
      return Promise.resolve();
    },
  },
  'state-bad-storage': {
    sessionStorage: { 'projects.track': '{broken', 'projects.archivedOpen': '[' },
    localStorage: { 'projects.expanded': 'null-ish', 'projects.otherOpen': '0' },
    run(d) {
      d.snap('fallbacks', { ui: plainValue(d.consts.projectsUi) });
      return Promise.resolve();
    },
  },
  'state-save': {
    sessionStorage: { 'projects.tab': 'plan' },
    localStorage: { 'projects.otherOpen': '1' },
    async run(d) {
      const ui = d.consts.projectsUi as Json;
      ui.selectedProjectId = 'p1';
      ui.trackByProject = { p1: 't2' };
      ui.groupMode = 'track';
      ui.archivedOpen = { 'card:p1:t1': true };
      ui.expandedProjects = { p1: true };
      ui.otherOpen = true;
      await d.call('saveProjectsUi');
      d.snap('saved', { storage: d.storage() });
      ui.selectedProjectId = null;
      ui.otherOpen = false;
      await d.call('saveProjectsUi');
      d.snap('cleared', { storage: d.storage() });
    },
  },

  // --- navigation ---
  'nav-tabs': {
    async run(d) {
      const ui = d.consts.projectsUi as Json;
      d.snap('no project', { tab: await d.call('projectTab'), nav: await d.call('projectNavigation') });
      await d.call('setProjectTab', 'p1', 'plan');
      await d.call('setProjectTab', { id: 'p2' }, 'files');
      await d.call('setProjectTab', 'p1', 'nonsense');
      await d.call('setProjectTab', null, 'plan');
      await d.call('setProjectTab', undefined, 'git');
      ui.selectedProjectId = 'p1';
      d.snap('set', { p1: await d.call('projectTab'), p2: await d.call('projectTab', 'p2'), byObject: await d.call('projectTab', { id: 'p2' }), nav: plainValue(ui.navigationByProject) });
      d.world.omit.add('noteScreen');
      await d.call('setProjectTab', 'p1', 'knowledge');
      d.snap('without nav-back', { tab: await d.call('projectTab', 'p1') });
    },
  },
  'nav-session-memory': {
    async run(d) {
      const ui = d.consts.projectsUi as Json;
      await d.call('rememberProjectSession', 'p1', 's1');
      await d.call('rememberProjectSession', 'p1', null);
      await d.call('rememberProjectSession', { id: 'p2' }, 's6');
      d.snap('remembered', { nav: plainValue(ui.navigationByProject) });
      await d.call('rememberProjectOverview', 'p1');
      await d.call('rememberProjectOverview', 'p3');
      d.snap('overview', { nav: plainValue(ui.navigationByProject) });
      await d.call('rememberProjectSession', 'p1', 's1');
      await d.call('rekeyProjectSessionState', 's1', 's1');
      await d.call('rekeyProjectSessionState', '', 'x');
      await d.call('rekeyProjectSessionState', 's1', 's1-real');
      d.snap('rekeyed', { nav: plainValue(ui.navigationByProject) });
      await d.call('forgetProjectSessionState', 's-other');
      await d.call('forgetProjectSessionState', 's1-real');
      d.snap('forgotten', { nav: plainValue(ui.navigationByProject) });
    },
  },
  'nav-tab-session': {
    async run(d) {
      const p1 = project('p1', d.world);
      const s1 = session(d.world, 's1');
      const ask = async (label: string): Promise<void> => {
        const found = jsonOrNull(await d.call('projectTabSession', p1));
        d.snap(label, { found: found ? found.sessionId : null, tab: await d.call('sessionTabState', p1) });
      };
      await ask('nothing remembered');
      await d.call('rememberProjectSession', 'p1', 's1');
      d.world.openSessions = undefined;
      await ask('no openSessions');
      d.world.openSessions = new Map();
      await ask('terminal gone');
      d.world.openSessions.set('s1', { session: s1 });
      await ask('terminal open');
      d.world.sessionMap.delete('s1');
      await ask('from the entry');
      d.world.sessionMap.set('s1', s1);
      d.world.openSessions.clear();
      d.world.stopped.add('s1');
      await ask('stopped but shown');
      d.world.omit.add('stoppedSessionShown');
      await ask('no stopped-session.js');
      d.world.omit.delete('stoppedSessionShown');
      await d.call('rememberProjectSession', 'p1', 's6');
      d.world.stopped.add('s6');
      await ask('a session of another project');
      await d.call('showTabSession', s1);
      await d.call('showTabSession', session(d.world, 's3'));
      d.world.omit.add('stoppedSessionShown');
      await d.call('showTabSession', s1);
      d.snap('shown');
    },
  },

  // --- icons ---
  'icons-all': {
    run(d) {
      const out: Record<string, string[]> = {};
      for (const [name, make] of Object.entries(d.consts.PICONS)) out[name] = [make(), make(10), make(18)];
      d.snap('picons', { names: Object.keys(d.consts.PICONS), markup: out });
      return Promise.resolve();
    },
  },
  'icons-cli': {
    async run(d) {
      for (const platform of ['darwin', 'win32', 'linux']) {
        d.setPlatform(platform);
        d.snap(platform, { name: await d.call('fileManagerName') });
      }
      d.snap('cli icons', {
        terminal: await d.call('cliIcon', { type: 'terminal' }),
        terminal12: await d.call('cliIcon', { type: 'terminal' }, 12),
        claude: await d.call('cliIcon', { runtime: 'claude' }),
        codex: await d.call('cliIcon', { runtime: 'codex' }, 12),
        opencode: await d.call('cliIcon', { runtime: 'opencode' }, 12),
        unknown: await d.call('cliIcon', { runtime: 'mystery' }, 9),
        none: await d.call('cliIcon', {}),
      });
    },
  },
  ...TREE_SCENARIOS,
  ...STATUS_SCENARIOS,
};
