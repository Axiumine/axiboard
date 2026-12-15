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

export const NOW = Date.UTC(2026, 0, 1, 12);
export const HOME = '/work/demo';
const HOUR = 3_600_000;

type Json = Record<string, unknown>;

/** The page both sides run in: the two elements projects-view.js looks up when it loads. */
export const PAGE_BODY = '<div id="project-viewer"></div><div id="main"></div>';

export interface Consts {
  projectsUi: Json & { navigationByProject: Map<string, Json> };
  PICONS: Record<string, (size?: number) => string>;
  PROJECT_WORKSPACE_TABS: Set<string>;
  PLAN_TABS: Set<string>;
  GROUP_STATE_ORDER: string[];
  GROUP_STATE_LABEL: Record<string, string>;
  PROJECT_DOT_STATES: string[];
}

export interface World {
  effects: unknown[];
  /** Names of optional members that are absent (a `typeof x === 'function'` guard sees undefined). */
  omit: Set<string>;
  running: Set<string>;
  stopped: Set<string>;
  dismissible: Set<string>;
  woke: Set<string>;
  schedules: Record<string, Array<{ enabled?: boolean }>>;
  cachedProjectTree: Json | null | undefined;
  cachedProjectTreeAll: Json | null | undefined;
  showArchived: boolean;
  searchMatchIds: Set<string> | null;
  activeSessionId: string | null;
  activePtyIds: Set<string>;
  attentionSessions: Set<string> | undefined;
  responseReadySessions: Set<string> | undefined;
  sessionBusyState: Map<string, boolean> | undefined;
  sessionSubagentState: Map<string, boolean> | undefined;
  openSessions: Map<string, { session?: Json }> | undefined;
  tasksByPath: Map<string, Json>;
  sidebarBridge: unknown;
  sessionMap: Map<string, Json>;
  [member: string]: unknown;
}

/** The names of the World that are page globals the helpers read (all but the knobs and the effects log). */
export const GLOBAL_NAMES = [
  'cachedProjectTree', 'cachedProjectTreeAll', 'showArchived', 'searchMatchIds', 'activeSessionId', 'activePtyIds', 'attentionSessions',
  'responseReadySessions', 'sessionBusyState', 'sessionSubagentState', 'openSessions', 'tasksByPath', 'sidebarBridge', 'sessionMap',
  'refreshProjectViews', 'noteScreen', 'stoppedSessionShown', 'showStoppedSession', 'showSession', 'schedulesForProject', 'scheduleChipHtml',
  'resolveDefaultSessionOptions', 'launchNewSession', 'showNewSessionMenu', 'isSessionRunning', 'sessionEventTime', 'projectWokeAt',
  'syncProjectSide', 'applyProjectSubline', 'refreshProjectDrawers', 'projectSnoozedKey', 'renderProjectList', 'refreshSessionsBar',
  'forgetTerminalHistory', 'isDismissibleSession', 'dismissSession', 'forkSessionInPlace', 'toggleSessionStar', 'sessionStarColor',
  'starIconSvg', 'sessionMemoryElement', 'paintSessionMemory', 'selectSession', 'showContextMenu', 'sessionMenuItems', 'renderJsonlText',
  'pollActiveSessions', 'loadProjects', 'openFileInWindow',
] as const;
const OPTIONAL = new Set(['noteScreen', 'stoppedSessionShown', 'schedulesForProject', 'scheduleChipHtml', 'refreshSessionsBar', 'isDismissibleSession', 'renderJsonlText']);

export interface Started { done: Promise<unknown> }

export interface Driver {
  world: World;
  document: Document;
  /** What the legacy file declared with const: its state and constants. */
  consts: Consts;
  /** A helper by its global name; the result once it settled. */
  call(fn: string, ...args: unknown[]): Promise<unknown>;
  /** A synchronous call, no waiting. */
  callSync(fn: string, ...args: unknown[]): unknown;
  /** Dispatch a DOM event on an element, then let promises settle. */
  fire(el: Element, type: string, init?: Json): Promise<void>;
  click(el: Element): Promise<void>;
  tick(ms: number): Promise<void>;
  settle(): Promise<void>;
  setPlatform(platform: string): void;
  html(node: Node | null): unknown;
  storage(): { local: Record<string, string>; session: Record<string, string> };
  snap(label: string, extra?: unknown): void;
}

export interface Scenario {
  results?: Record<string, unknown>;
  localStorage?: Record<string, string>;
  sessionStorage?: Record<string, string>;
  run(d: Driver): Promise<void>;
}

/** A JSON form of anything a scenario returns: nodes by name, functions as '[fn]', Maps and Sets as arrays. */
export function plainValue(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, (_key, v: unknown) => {
    if (typeof v === 'function') return '[fn]';
    // Maps and Sets made inside the jsdom window are of another realm: test the tag, not instanceof.
    const tag = v && typeof v === 'object' ? Object.prototype.toString.call(v) : '';
    if (tag === '[object Map]') return [...(v as Map<unknown, unknown>)];
    if (tag === '[object Set]') return [...(v as Set<unknown>)];
    if (v && typeof v === 'object' && typeof (v as Node).nodeType === 'number') return nodeName(v as Element);
    return v;
  }) ?? 'null');
}

/** An element as a short name: tag, id, classes, session id. */
export function nodeName(el: Element): string {
  const data = (el as HTMLElement).dataset || {};
  const named = data.sessionId || data.projectId || data.trackKey;
  return `[${el.localName}${el.id ? `#${el.id}` : ''}${el.className && typeof el.className === 'string' ? `.${el.className.split(/\s+/).join('.')}` : ''}${named ? ` ${named}` : ''}]`;
}

const ses = (sessionId: string, fields: Json = {}): Json => ({ sessionId, type: 'claude', runtime: 'claude', modified: NOW - HOUR, ...fields });

/** The full project tree (archived sessions included) of the demo. */
export function demoTree(): { projects: Json[] } {
  return {
    projects: [
      {
        id: 'p1', name: 'Shop <demo>', slug: 'shop', root: `${HOME}/shop`, defaultCwd: null,
        folders: [{ path: `${HOME}/shop`, mode: 'in-place' }, { path: `${HOME}/shop.worktrees/feat`, mode: 'worktree' }],
        sessions: [
          ses('s1', { name: 'Fix login', messageCount: 4, projectId: 'p1', projectPath: `${HOME}/shop` }),
          ses('s2', { name: 'Old idea', archived: 1, modified: NOW - 5 * HOUR, projectId: 'p1' }),
        ],
        tracks: [
          {
            id: 't1', name: 'Cart', cwd: `${HOME}/shop.worktrees/feat`, cli: 'codex',
            sessions: [
              ses('s3', { runtime: 'codex', summary: 'Cart totals', trackId: 't1', launchedBy: 's1', squadName: 'builder', modified: NOW - 2 * HOUR, messageCount: 12, starred: 1, projectId: 'p1' }),
              ses('s4', { type: 'terminal', runtime: undefined, trackId: 't1', name: 'dev server', modified: NOW - 30 * 60_000, projectId: 'p1' }),
              ses('s5', { archived: 1, trackId: 't1', name: 'Cart spike', modified: NOW - 9 * HOUR, projectId: 'p1' }),
            ],
          },
          { id: 't2', name: 'Auth <x>', sessions: [] },
        ],
      },
      {
        id: 'p2', name: 'organization & sso', slug: 'web', root: `${HOME}/web`, branchName: 'release', sharedBranch: false,
        iconUrl: 'file:///data/project-icons/p2-0123456789abcdef.png', folders: [{ path: `${HOME}/web.worktrees/a`, mode: 'worktree' }],
        sessions: [ses('s6', { runtime: 'opencode', aiTitle: 'Docs pass', formerTrackName: 'Old track', modified: NOW - 26 * HOUR, projectId: 'p2' })],
        tracks: [],
      },
      { id: 'p3', name: 'x-ray_vision', slug: 'xray', root: `${HOME}/xray`, branchName: 'main', sessions: [] },
    ],
  };
}

/** The same tree without its archived sessions, as objects of their own (app.js keeps two). */
function workingTree(all: { projects: Json[] }): { projects: Json[] } {
  const live = (list: unknown): Json[] => (list as Json[]).filter((s) => !s.archived).map((s) => ({ ...s }));
  return {
    projects: all.projects.map((p) => ({
      ...p,
      sessions: live(p.sessions),
      ...(p.tracks ? { tracks: (p.tracks as Json[]).map((t) => ({ ...t, sessions: live(t.sessions) })) } : {}),
    })),
  };
}

/** The state a scenario starts from: the same on both sides. */
export function createWorld(document: Document): World {
  const effects: unknown[] = [];
  const record = (entry: Json): void => { effects.push(entry); };
  const all = demoTree();
  const sessionMap = new Map<string, Json>();
  const collect = (list: Json[]): void => { for (const s of list) sessionMap.set(s.sessionId as string, s); };
  for (const p of all.projects) {
    collect(p.sessions as Json[]);
    for (const t of (p.tracks as Json[] | undefined) || []) collect(t.sessions as Json[]);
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
    schedulesForProject: (p: Json) => world.schedules[p.id as string] || [],
    scheduleChipHtml: (s: Json) => `<span class="sched-chip">${String(s.scheduleId)}</span>`,
    resolveDefaultSessionOptions: async (target: Json) => { record({ resolveDefaultSessionOptions: target }); return { runtime: 'claude', permissionMode: 'default' }; },
    launchNewSession: (target: Json, options: Json) => record({ launchNewSession: { target, options } }),
    showNewSessionMenu: (p: Json, t: Json | null, anchor: unknown) => record({ showNewSessionMenu: { project: p.id, track: t ? t.id : null, anchor: anchor instanceof Object && 'localName' in anchor ? nodeName(anchor as Element) : anchor } }),
    isSessionRunning: (id: string) => world.running.has(id),
    sessionEventTime: (s: Json) => (s.eventTime ?? s.modified ?? 0) as number,
    projectWokeAt: (p: Json) => world.woke.has(p.id as string),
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
    sessionMemoryElement: (id: string) => { const el = document.createElement('span'); el.className = 'pane-ram'; el.dataset.id = id; return el; },
    paintSessionMemory: (el: HTMLElement) => { el.textContent = '120 MB'; record({ paintSessionMemory: el.dataset.id }); },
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

const project = (id: string, world: World): Json => (world.cachedProjectTreeAll!.projects as Json[]).find((p) => p.id === id)!;
const track = (p: Json, id: string): Json => (p.tracks as Json[]).find((t) => t.id === id)!;

/** A row of a session in the demo, in the document, ready for the hover scenarios. */
function hoverable(d: Driver, row: HTMLElement, hover: { on: boolean }): void {
  const matches = row.matches.bind(row);
  row.matches = ((sel: string) => (sel === ':hover' ? hover.on : matches(sel))) as typeof row.matches;
  d.document.body.appendChild(row);
}
const rectOf = (row: Element, rect: { left: number; top: number; width: number; height: number }): void => {
  (row as HTMLElement).getBoundingClientRect = () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top, toJSON() { return rect; } }) as DOMRect;
};
const stubPreview = (d: Driver, sizes: { offsetHeight?: number; scrollHeight?: number; clientHeight?: number }): void => {
  const el = d.document.querySelector('.session-turn-preview') as HTMLElement;
  const text = el.querySelector('.session-turn-preview-text') as HTMLElement;
  if (sizes.offsetHeight !== undefined) Object.defineProperty(el, 'offsetHeight', { value: sizes.offsetHeight, configurable: true });
  if (sizes.scrollHeight !== undefined) Object.defineProperty(text, 'scrollHeight', { value: sizes.scrollHeight, configurable: true });
  if (sizes.clientHeight !== undefined) Object.defineProperty(text, 'clientHeight', { value: sizes.clientHeight, configurable: true });
};

export const SCENARIOS: Record<string, Scenario> = {
  // --- projectsUi and its storage ---
  'state-defaults': {
    async run(d) {
      d.snap('fresh', { ui: plainValue(d.consts.projectsUi) });
      d.snap('constants', plainValue({
        tabs: d.consts.PROJECT_WORKSPACE_TABS, plan: d.consts.PLAN_TABS, order: d.consts.GROUP_STATE_ORDER,
        labels: d.consts.GROUP_STATE_LABEL, dots: d.consts.PROJECT_DOT_STATES,
      }));
    },
  },
  'state-from-storage': {
    sessionStorage: { 'projects.selected': 'p1', 'projects.track': '{"p1":"t1"}', 'projects.archivedOpen': '{"pane:p1":true}' },
    localStorage: { 'projects.groupMode': 'state', 'projects.expanded': '{"p1":true,"p2":false}', 'projects.otherOpen': '1' },
    async run(d) { d.snap('seeded', { ui: plainValue(d.consts.projectsUi) }); },
  },
  'state-bad-storage': {
    sessionStorage: { 'projects.track': '{broken', 'projects.archivedOpen': '[' },
    localStorage: { 'projects.expanded': 'null-ish', 'projects.otherOpen': '0' },
    async run(d) { d.snap('fallbacks', { ui: plainValue(d.consts.projectsUi) }); },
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
      const s1 = d.world.sessionMap.get('s1')!;
      const ask = async (label: string): Promise<void> => {
        const found = (await d.call('projectTabSession', p1)) as Json | null;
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
      await d.call('showTabSession', d.world.sessionMap.get('s3')!);
      d.world.omit.add('stoppedSessionShown');
      await d.call('showTabSession', s1);
      d.snap('shown');
    },
  },

  // --- icons ---
  'icons-all': {
    async run(d) {
      const out: Record<string, string[]> = {};
      for (const [name, make] of Object.entries(d.consts.PICONS)) out[name] = [make(), make(10), make(18)];
      d.snap('picons', { names: Object.keys(d.consts.PICONS), markup: out });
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

  // --- the project tree ---
  'tree-current': {
    async run(d) {
      const ui = d.consts.projectsUi as Json;
      const ids = (tree: unknown): unknown => ((tree as { projects: Json[] } | null | undefined)?.projects || []).map((p) => `${p.id}:${(p.sessions as Json[]).length}`);
      d.snap('working', { tree: ids(await d.call('currentProjectTree')) });
      d.world.searchMatchIds = new Set(['s1']);
      d.snap('searching', { tree: ids(await d.call('currentProjectTree')) });
      d.world.searchMatchIds = null;
      d.world.showArchived = true;
      d.snap('archived shown', { tree: ids(await d.call('currentProjectTree')) });
      d.snap('find', {
        none: await d.call('findTreeProject', null),
        p1: ((await d.call('findTreeProject', 'p1')) as Json).name,
        p2: ((await d.call('findTreeProject', 'p2')) as Json).name,
        missing: await d.call('findTreeProject', 'nope'),
      });
      d.world.cachedProjectTree = undefined;
      d.snap('only the full tree', { p3: ((await d.call('findTreeProject', 'p3')) as Json).name });
      ui.selectedProjectId = 'p2';
      d.snap('selected', { name: ((await d.call('selectedProject')) as Json).name });
      ui.selectedProjectId = 'gone';
      d.snap('selected gone', { value: await d.call('selectedProject') });
    },
  },
  'tree-sessions': {
    async run(d) {
      const p1 = project('p1', d.world);
      const ids = (list: unknown): string[] => (list as Json[]).map((s) => s.sessionId as string);
      d.world.sessionMap.get('s5')!.eventTime = NOW;
      d.snap('archived', {
        all: ids(await d.call('archivedSessionsOf', p1)),
        general: ids(await d.call('archivedSessionsOf', p1, 'general')),
        t1: ids(await d.call('archivedSessionsOf', p1, 't1')),
        t2: ids(await d.call('archivedSessionsOf', p1, 't2')),
        unknown: ids(await d.call('archivedSessionsOf', p1, 'zz')),
        p2: ids(await d.call('archivedSessionsOf', project('p2', d.world))),
        notInFullTree: ids(await d.call('archivedSessionsOf', { id: 'new', sessions: [{ sessionId: 'n1', archived: 1 }, { sessionId: 'n2' }], tracks: [] })),
      });
      d.snap('all sessions', {
        p1: ids(await d.call('projectSessionsAll', p1)),
        p3: ids(await d.call('projectSessionsAll', project('p3', d.world))),
        bare: ids(await d.call('projectSessionsAll', {})),
      });
    },
  },
  'tree-archived-section': {
    async run(d) {
      const p1 = project('p1', d.world);
      const sessions = (await d.call('archivedSessionsOf', p1)) as Json[];
      const closed = (await d.call('buildArchivedSection', p1, sessions, 'pane:p1', { showTrack: true, rowClass: 'pane-session archived' })) as HTMLElement;
      d.document.body.appendChild(closed);
      d.snap('closed', { html: d.html(closed) });
      await d.click(closed.querySelector('.archived-toggle')!);
      d.snap('clicked open', { storage: d.storage(), ui: plainValue((d.consts.projectsUi as Json).archivedOpen) });
      const open = (await d.call('buildArchivedSection', p1, sessions, 'pane:p1', { showTrack: false, rowClass: 'tcard-session' })) as HTMLElement;
      d.document.body.appendChild(open);
      d.snap('open', { html: d.html(open) });
      await d.click(open.querySelector('.archived-toggle')!);
      d.snap('clicked closed', { storage: d.storage(), ui: plainValue((d.consts.projectsUi as Json).archivedOpen) });
      const empty = (await d.call('buildArchivedSection', p1, [], 'pane:none', {})) as HTMLElement;
      d.snap('empty', { html: d.html(empty) });
    },
  },
  'tree-paths': {
    async run(d) {
      d.snap('basename', {
        unix: await d.call('pathBasename', '/a/b/c'),
        windows: await d.call('pathBasename', 'C:\\work\\demo\\app'),
        trailing: await d.call('pathBasename', '/a/b/c/'),
        root: await d.call('pathBasename', '/'),
        empty: await d.call('pathBasename', ''),
        none: await d.call('pathBasename', null),
      });
      d.snap('inside', {
        same: await d.call('isPathInside', '/a/b', '/a/b'),
        child: await d.call('isPathInside', '/a/b/c', '/a/b'),
        sibling: await d.call('isPathInside', '/a/bc', '/a/b'),
        windows: await d.call('isPathInside', 'C:\\w\\x', 'C:\\w'),
        noRoot: await d.call('isPathInside', '/a', ''),
        noChild: await d.call('isPathInside', null, '/a'),
      });
      d.snap('labels', {
        root: await d.call('projectRootLabel', `${HOME}/shop`),
        inside: await d.call('projectRootLabel', `${HOME}/shop/packages/ui`),
        other: await d.call('projectRootLabel', '/elsewhere'),
        mode: [await d.call('projectFolderMode', `${HOME}/shop.worktrees/feat`), await d.call('projectFolderMode', `${HOME}/shop`), await d.call('projectFolderMode', '/nope')],
        branch: [
          await d.call('projectBranchName', project('p1', d.world)),
          await d.call('projectBranchName', project('p2', d.world)),
          await d.call('projectBranchName', project('p3', d.world)),
          await d.call('projectBranchName', { id: 'x', sharedBranch: true }),
        ],
      });
      const owner = async (session: unknown): Promise<unknown> => {
        const found = (await d.call('projectForSession', session)) as { project: Json; byCwd: boolean } | null;
        return found ? { project: found.project.id, byCwd: found.byCwd } : null;
      };
      d.snap('owner', {
        none: await owner(null),
        explicit: await owner({ projectId: 'p2' }),
        unknownId: await owner({ projectId: 'nope', projectPath: `${HOME}/web/sub` }),
        byFolder: await owner({ projectPath: `${HOME}/shop/sub` }),
        outside: await owner({ projectPath: '/elsewhere' }),
      });
    },
  },
  'tree-mutations': {
    async run(d) {
      const names = (tree: unknown): unknown => ((tree as { projects: Json[] }).projects).map((p) => ({
        id: p.id, sessions: (p.sessions as Json[]).map((s) => s.sessionId),
        tracks: ((p.tracks as Json[] | undefined) || []).map((t) => [t.id, (t.sessions as Json[]).map((s) => s.sessionId)]),
      }));
      const working = d.world.cachedProjectTree as { projects: Json[] };
      const before = (working.projects[0].sessions as Json[])[0];
      d.world.sessionMap.get('s1')!.name = 'Fix login (renamed)';
      d.world.sessionMap.delete('s6');
      await d.callSync('dedupTree', working);
      const after = (working.projects[0].sessions as Json[])[0];
      d.snap('dedup', {
        merged: after.name, sameObject: after === d.world.sessionMap.get('s1'), replaced: before !== after,
        addedToMap: d.world.sessionMap.has('s6'), tree: names(working),
      });
      await d.callSync('dedupTree', null);
      await d.callSync('injectPendingIntoTree', null);
      await d.callSync('injectPendingIntoTree', { sessionId: 'n0' });
      await d.callSync('injectPendingIntoTree', { sessionId: 'n1', projectId: 'p1', trackId: null });
      await d.callSync('injectPendingIntoTree', { sessionId: 'n2', projectId: 'p1', trackId: 't2' });
      await d.callSync('injectPendingIntoTree', { sessionId: 'n3', projectId: 'p1', trackId: 'gone' });
      await d.callSync('injectPendingIntoTree', { sessionId: 'n1', projectId: 'p1' });
      await d.callSync('injectPendingIntoTree', { sessionId: 'n4', projectId: 'zz' });
      d.snap('injected', { working: names(d.world.cachedProjectTree), all: names(d.world.cachedProjectTreeAll) });
      await d.callSync('removeSessionFromTrees', 'n1');
      await d.callSync('removeSessionFromTrees', 's3');
      d.snap('removed', { working: names(d.world.cachedProjectTree), all: names(d.world.cachedProjectTreeAll) });
      d.world.cachedProjectTree = undefined;
      await d.callSync('removeSessionFromTrees', 's1');
      d.snap('one tree', { all: names(d.world.cachedProjectTreeAll) });
    },
  },
  'tree-tasks': {
    async run(d) {
      const p1 = project('p1', d.world);
      const [root, feat] = [`${HOME}/shop`, `${HOME}/shop.worktrees/feat`];
      d.snap('paths', { tree: await d.call('treeTaskPaths', d.world.cachedProjectTreeAll), none: await d.call('treeTaskPaths', null) });
      d.snap('targets', {
        project: await d.call('launchTargetFor', p1),
        track: await d.call('launchTargetFor', p1, track(p1, 't1')),
        trackNoCwd: await d.call('launchTargetFor', p1, track(p1, 't2')),
        withDefault: await d.call('launchTargetFor', { ...p1, defaultCwd: `${HOME}/default` }),
      });
      d.snap('no tasks', { pseudo: await d.call('taskPseudoProject', p1), running: await d.call('runningTasksFor', p1) });
      d.world.tasksByPath.set(root, { tasks: [{ label: 'build', run: { running: true } }, { label: 'lint', run: null }], hasTaskFile: true });
      d.snap('one folder', { pseudo: await d.call('taskPseudoProject', p1), running: await d.call('runningTasksFor', p1) });
      d.world.tasksByPath.set(feat, { tasks: [{ label: 'dev', run: { running: true } }], error: 'bad json' });
      d.world.tasksByPath.set('/unrelated', { tasks: [{ label: 'x' }] });
      d.snap('two folders', { pseudo: await d.call('taskPseudoProject', p1), running: await d.call('runningTasksFor', p1) });
    },
  },
  'tree-schedule-button': {
    async run(d) {
      const p1 = project('p1', d.world);
      d.snap('none', { html: await d.call('scheduleButtonHtml', p1, 'ws-sched') });
      d.world.schedules.p1 = [{ enabled: true }, { enabled: false }];
      d.snap('some on', { html: await d.call('scheduleButtonHtml', p1, 'ws-sched'), small: await d.call('scheduleButtonHtml', p1, 'ws-sched2', true) });
      d.world.schedules.p1 = [{ enabled: false }];
      d.snap('all off', { html: await d.call('scheduleButtonHtml', p1, 'ws-sched') });
      d.world.schedules.p1 = [{ enabled: true }];
      d.snap('one', { html: await d.call('scheduleButtonHtml', p1, 'ws-sched') });
      d.world.omit.add('schedulesForProject');
      d.snap('without schedules.js', { html: await d.call('scheduleButtonHtml', p1, 'ws-sched') });
    },
  },
  'tree-launch-from-track': {
    async run(d) {
      const p1 = project('p1', d.world);
      const anchor = d.document.createElement('button');
      anchor.id = 'plus';
      await d.call('launchFromTrack', p1, track(p1, 't1'), anchor);
      d.snap('track with a cli');
      await d.call('launchFromTrack', p1, track(p1, 't2'), anchor);
      d.snap('track without');
      await d.call('launchFromTrack', p1, null, anchor);
      d.snap('no track');
    },
  },

  // --- identity ---
  'identity-marks': {
    async run(d) {
      d.snap('hue', { values: [await d.call('projectHue', 'p1'), await d.call('projectHue', 'a-much-longer-project-identifier'), await d.call('projectHue', ''), await d.call('projectHue', 42), await d.call('projectHue', undefined)] });
      const names = ['Organization & SSO', 'web-app', 'shop', 'x', '  spaced   out  ', '& & &', '', null, 'snake_case_name', 'élan vital', '日本語 テスト', '3d printer'];
      const initials: unknown[] = [];
      for (const name of names) initials.push(await d.call('projectInitials', name));
      d.snap('initials results', { initials });
      d.snap('mark', {
        plain: await d.call('markHtml', project('p1', d.world)),
        big: await d.call('markHtml', project('p3', d.world), 40, 'proj-mark--lg'),
        icon: await d.call('markHtml', project('p2', d.world)),
        iconBig: await d.call('markHtml', project('p2', d.world), 52, 'x'),
        escaped: await d.call('markHtml', { id: 'q', name: 'A <b> & "c"', iconUrl: 'file:///a"b.png' }),
      });
      d.snap('mark button', { plain: await d.call('markButtonHtml', project('p1', d.world)), icon: await d.call('markButtonHtml', project('p2', d.world), 36), quoted: await d.call('markButtonHtml', { id: 'q', name: 'A "B"' }) });
    },
  },
  'identity-tracks': {
    async run(d) {
      const p1 = project('p1', d.world);
      d.snap('colors', {
        general: await d.call('trackColors', p1, null),
        t1: await d.call('trackColors', p1, track(p1, 't1')),
        t2: await d.call('trackColors', p1, track(p1, 't2')),
        unknown: await d.call('trackColors', p1, { id: 'zz' }),
        noTracks: await d.call('trackColors', project('p3', d.world), { id: 'zz' }),
      });
      d.snap('tags', {
        general: await d.call('trackTagHtml', p1, null),
        t1: await d.call('trackTagHtml', p1, track(p1, 't1')),
        t2: await d.call('trackTagHtml', p1, track(p1, 't2')),
      });
      d.snap('labels', {
        terminal: await d.call('cliLabel', { type: 'terminal' }),
        claude: await d.call('cliLabel', { runtime: 'claude' }),
        none: await d.call('cliLabel', {}),
        codex: await d.call('cliLabel', { runtime: 'codex' }),
        opencode: await d.call('cliLabel', { runtime: 'opencode' }),
        mystery: await d.call('cliLabel', { runtime: 'mystery' }),
      });
      d.snap('titles', {
        name: await d.call('sessionTitle', { name: 'Implement the following plan: do <it>' }),
        ai: await d.call('sessionTitle', { aiTitle: '  Fix   spaced ' }),
        summary: await d.call('sessionTitle', { summary: 'A summary' }),
        none: await d.call('sessionTitle', {}),
        tags: await d.call('sessionTitle', { name: '<command>/clear</command>' }),
      });
    },
  },

  // --- archiving ---
  'archive-toggle': {
    async run(d) {
      const live = d.world.sessionMap.get('s1')!;
      await d.call('toggleArchiveSession', live);
      d.snap('archived a live session', { archived: live.archived });
      await d.call('toggleArchiveSession', live);
      d.snap('unarchived', { archived: live.archived });
      const idle = d.world.sessionMap.get('s3')!;
      await d.call('toggleArchiveSession', idle);
      d.snap('archived an idle one', { archived: idle.archived });
    },
  },

  // --- a session row ---
  'row-variants': {
    async run(d) {
      const p1 = project('p1', d.world);
      const p2 = project('p2', d.world);
      d.world.activeSessionId = 's1';
      d.world.attentionSessions!.add('s1');
      d.world.responseReadySessions!.add('s3');
      d.world.sessionBusyState!.set('s3', true);
      d.world.sessionSubagentState!.set('s3', true);
      d.world.schedules.p1 = [];
      const row = async (label: string, proj: Json, session: Json, options?: Json): Promise<void> => {
        d.snap(label, { html: d.html((await d.call('buildSessionRow', proj, session, options)) as HTMLElement) });
      };
      await row('attention, general', p1, d.world.sessionMap.get('s1')!);
      await row('launched, starred, track', p1, d.world.sessionMap.get('s3')!);
      await row('terminal', p1, d.world.sessionMap.get('s4')!);
      await row('formerly, opencode', p2, d.world.sessionMap.get('s6')!, { className: 'tcard-session' });
      await row('no track tag', p1, d.world.sessionMap.get('s3')!, { showTrack: false });
      d.world.running.add('s3');
      await row('running', p1, { ...d.world.sessionMap.get('s3')!, scheduleId: 'sch1', modified: undefined, messageCount: 0, name: 'Implement the following plan: <tidy>' });
      d.world.dismissible.add('s6');
      await row('dismissible', p2, d.world.sessionMap.get('s6')!);
      d.world.omit.add('isDismissibleSession');
      d.world.omit.add('scheduleChipHtml');
      await row('archived, no helpers', p1, { ...d.world.sessionMap.get('s2')!, scheduleId: 'sch2' });
      d.world.responseReadySessions = undefined;
      d.world.sessionBusyState = undefined;
      d.world.sessionSubagentState = undefined;
      await row('without the app state', p1, d.world.sessionMap.get('s4')!);
      d.snap('end');
    },
  },
  'row-clicks': {
    async run(d) {
      const p1 = project('p1', d.world);
      const make = async (id: string, options: Json = {}): Promise<HTMLElement> => {
        const row = (await d.call('buildSessionRow', p1, d.world.sessionMap.get(id)!, options)) as HTMLElement;
        d.document.body.appendChild(row);
        return row;
      };
      const plain = await make('s3');
      await d.click(plain);
      await d.click(plain.querySelector('.pane-pin')!);
      await d.click(plain.querySelector('.pane-row-fork')!);
      d.snap('row, star, fork', { aria: plain.querySelector('.pane-pin')!.getAttribute('aria-pressed') });
      await d.fire(plain, 'contextmenu', { clientX: 14, clientY: 22 });
      d.snap('context menu');
      await d.click(plain.querySelector('.pane-row-archive')!);
      d.snap('archive button', { archived: d.world.sessionMap.get('s3')!.archived });
      d.world.dismissible.add('s6');
      const dismissible = await make('s6');
      await d.click(dismissible.querySelector('.pane-row-archive')!);
      d.snap('dismiss button', { forkButton: !!dismissible.querySelector('.pane-row-fork') });
      const terminal = await make('s4');
      d.snap('terminal row has no buttons but the star', { buttons: Array.from(terminal.querySelectorAll('button')).map((b) => b.className) });
      const nofork = await make('s6', { hoverPreview: true });
      d.snap('opencode cannot fork', { fork: !!nofork.querySelector('.pane-row-fork') });
    },
  },
  'row-star': {
    async run(d) {
      const pin = d.document.createElement('button');
      await d.call('paintPaneStar', pin, { sessionId: 's3', starred: 1 });
      d.snap('pinned', { html: d.html(pin) });
      await d.call('paintPaneStar', pin, { sessionId: 's3', starred: 0 });
      d.snap('unpinned', { html: d.html(pin) });
    },
  },

  // --- hover preview ---
  'hover-show': {
    results: { getSessionLastMessage: { text: 'Done <fast> & well', truncated: false } },
    async run(d) {
      const p1 = project('p1', d.world);
      const hover = { on: true };
      const row = (await d.call('buildSessionRow', p1, d.world.sessionMap.get('s3')!, { hoverPreview: true })) as HTMLElement;
      hoverable(d, row, hover);
      rectOf(row, { left: 40, top: 100, width: 300, height: 30 });
      await d.fire(row, 'mouseenter');
      await d.tick(349);
      d.snap('before the delay', { preview: !!d.document.querySelector('.session-turn-preview') });
      await d.tick(1);
      await d.settle();
      const preview = d.document.querySelector('.session-turn-preview')!;
      d.snap('shown', { html: d.html(preview) });
      stubPreview(d, { offsetHeight: 80, scrollHeight: 200, clientHeight: 100 });
      await d.fire(row, 'mouseleave');
      d.snap('left', { html: d.html(preview) });
      await d.fire(row, 'mouseenter');
      await d.tick(350);
      await d.settle();
      d.snap('clipped, from the cache', { html: d.html(preview) });
      rectOf(row, { left: 900, top: 700, width: 300, height: 30 });
      await d.fire(row, 'mouseleave');
      await d.fire(row, 'mouseenter');
      await d.tick(350);
      await d.settle();
      d.snap('flipped above, pushed in', { html: d.html(preview) });
      d.world.omit.add('renderJsonlText');
      d.world.sessionMap.get('s3')!.eventTime = NOW + 1;
      await d.fire(row, 'mouseleave');
      await d.fire(row, 'mouseenter');
      await d.tick(350);
      await d.settle();
      d.snap('new turn, no jsonl reader', { html: d.html(preview) });
    },
  },
  'hover-guards': {
    results: { getSessionLastMessage: { text: 'Hello' } },
    async run(d) {
      const p1 = project('p1', d.world);
      const hover = { on: true };
      const make = async (id: string): Promise<HTMLElement> => {
        const row = (await d.call('buildSessionRow', p1, d.world.sessionMap.get(id)!, { hoverPreview: true })) as HTMLElement;
        hoverable(d, row, hover);
        return row;
      };
      d.world.sessionBusyState!.set('s3', true);
      const busy = await make('s3');
      await d.fire(busy, 'mouseenter');
      await d.tick(1000);
      d.snap('a busy session shows nothing', { preview: !!d.document.querySelector('.session-turn-preview') });
      d.world.sessionBusyState!.set('s3', false);
      const row = await make('s3');
      hover.on = false;
      await d.fire(row, 'mouseenter');
      await d.tick(350);
      await d.settle();
      d.snap('not hovered when the timer fires', { preview: !!d.document.querySelector('.session-turn-preview') });
      hover.on = true;
      await d.fire(row, 'mouseenter');
      await d.fire(row, 'mouseleave');
      await d.tick(1000);
      d.snap('left before the delay');
      await d.fire(row, 'mouseenter');
      await d.click(row);
      await d.tick(1000);
      d.snap('clicked while waiting', { preview: !!d.document.querySelector('.session-turn-preview') });
      await d.call('hideSessionHoverPreview', 'other');
      await d.call('hideSessionHoverPreview');
    },
  },
  'hover-results': {
    async run(d) {
      const p1 = project('p1', d.world);
      const hover = { on: true };
      const cases: Array<[string, unknown]> = [
        ['an error', { error: 'no transcript' }],
        ['no text', { text: '' }],
        ['nothing', undefined],
        ['truncated', { text: 'Long message', truncated: true }],
      ];
      let n = 0;
      for (const [label, result] of cases) {
        const id = ['s1', 's3', 's4', 's6'][n++];
        d.world.sessionMap.get(id)!.eventTime = NOW + n;
        const row = (await d.call('buildSessionRow', p1, d.world.sessionMap.get(id)!, { hoverPreview: true })) as HTMLElement;
        hoverable(d, row, hover);
        d.world.effects.push({ case: label });
        await d.fire(row, 'mouseenter');
        await d.tick(350);
        await d.settle();
        d.snap(label, { preview: d.document.querySelector('.session-turn-preview') ? d.html(d.document.querySelector('.session-turn-preview')) : null, result: plainValue(result) });
        await d.fire(row, 'mouseleave');
      }
    },
  },
  'hover-api-fails': {
    results: { getSessionLastMessage: () => { throw new Error('ipc closed'); } },
    async run(d) {
      const p1 = project('p1', d.world);
      const hover = { on: true };
      const row = (await d.call('buildSessionRow', p1, d.world.sessionMap.get('s3')!, { hoverPreview: true })) as HTMLElement;
      hoverable(d, row, hover);
      await d.fire(row, 'mouseenter');
      await d.tick(350);
      await d.settle();
      d.snap('the call throws', { preview: !!d.document.querySelector('.session-turn-preview') });
    },
  },
  'hover-bridge': {
    results: { getSessionLastMessage: { text: 'In the sidebar' } },
    async run(d) {
      const p1 = project('p1', d.world);
      const hover = { on: true };
      d.world.sidebarBridge = { bringTo: (el: Element, anchor: Element) => { d.world.effects.push({ bringTo: [nodeName(el), nodeName(anchor)] }); } };
      const row = (await d.call('buildSessionRow', p1, d.world.sessionMap.get('s3')!, { hoverPreview: true })) as HTMLElement;
      hoverable(d, row, hover);
      await d.fire(row, 'mouseenter');
      await d.tick(350);
      await d.settle();
      d.snap('bridge asked to bring the preview', { html: d.html(d.document.querySelector('.session-turn-preview')) });
      d.world.sidebarBridge = null;
      await d.fire(row, 'mouseleave');
      await d.fire(row, 'mouseenter');
      await d.tick(350);
      await d.settle();
      d.snap('no bridge in a project window', {});
    },
  },

  // --- status ---
  'status-session': {
    async run(d) {
      const w = d.world;
      const s = (id: string): Json => ({ sessionId: id });
      const both = async (label: string): Promise<void> => {
        const out: Json = {};
        for (const id of ['s1', 's3', 's4']) out[id] = { state: await d.call('sessionState', s(id)), activity: await d.call('sessionActivity', s(id)) };
        d.snap(label, out);
      };
      await both('idle');
      w.running.add('s3');
      await both('running, not busy');
      w.sessionBusyState!.set('s3', true);
      await both('busy');
      w.sessionBusyState!.set('s3', false);
      w.sessionSubagentState!.set('s3', true);
      await both('subagent');
      w.responseReadySessions!.add('s4');
      w.responseReadySessions!.add('s3');
      await both('ready');
      w.attentionSessions!.add('s3');
      await both('attention');
      w.sessionSubagentState = undefined;
      w.attentionSessions!.delete('s3');
      await both('without the subagent map');
    },
  },
  'status-group': {
    async run(d) {
      const w = d.world;
      const list = (...ids: string[]): Json[] => ids.map((sessionId) => ({ sessionId }));
      const p1 = project('p1', w);
      d.snap('empty', { state: await d.call('groupState', []) });
      w.running.add('s3');
      w.sessionBusyState!.set('s3', true);
      w.responseReadySessions!.add('s4');
      d.snap('working beats unread', { a: await d.call('groupState', list('s4', 's3')), b: await d.call('groupState', list('s3', 's4')), idleOnly: await d.call('groupState', list('s1')), none: await d.call('groupState', list('s2')) });
      w.attentionSessions!.add('s4');
      d.snap('attention first', { state: await d.call('groupState', list('s3', 's4', 's1')) });
      d.snap('project dot', { project: await d.call('projectDotState', p1), p2: await d.call('projectDotState', project('p2', w)) });
      w.woke.add('p1');
      d.snap('woke', { project: await d.call('projectDotState', p1) });
    },
  },
  'status-dots': {
    async run(d) {
      d.snap('dots', {
        working: await d.call('stateDot', 'running'),
        extra: await d.call('stateDot', 'attention', 'proj-dot--lg'),
        none: await d.call('stateDot', ''),
        woke: await d.call('stateDot', 'woke'),
        unknown: await d.call('stateDot', 'mystery'),
      });
      const dot = d.document.createElement('span');
      dot.className = 'proj-dot idle';
      for (const state of ['running', 'woke', '', 'ready', 'mystery']) {
        await d.call('applyProjectDotState', dot, state);
        d.snap(`apply ${state || '(none)'}`, { html: d.html(dot) });
      }
    },
  },
  'status-header': {
    async run(d) {
      const w = d.world;
      const p1 = project('p1', w);
      const viewer = d.document.getElementById('project-viewer')!;
      await d.call('updateProjectHeaderStatus', p1);
      d.snap('no header', { html: d.html(viewer) });
      viewer.innerHTML = '<div class="ws-title-line"><span class="ws-title-status"></span></div><button class="ws-tab" data-tab="session"><span class="proj-dot idle"></span></button>';
      await d.call('updateProjectHeaderStatus', p1);
      d.snap('nothing running', { html: d.html(viewer) });
      w.running.add('s3');
      w.sessionBusyState!.set('s3', true);
      await d.call('updateProjectHeaderStatus', p1);
      d.snap('working', { html: d.html(viewer) });
      w.attentionSessions!.add('s3');
      await d.call('updateProjectHeaderStatus', p1);
      d.snap('attention', { html: d.html(viewer) });
      w.running.clear();
      w.attentionSessions!.clear();
      await d.call('updateProjectHeaderStatus', p1);
      d.snap('quiet again', { html: d.html(viewer) });
      viewer.innerHTML = '<div class="ws-title-line"></div>';
      w.running.add('s3');
      await d.call('updateProjectHeaderStatus', p1);
      d.snap('title line only', { html: d.html(viewer) });
    },
  },
  'status-roll-up': {
    async run(d) {
      const w = d.world;
      const body = d.document.createElement('div');
      body.id = 'roll';
      d.document.body.appendChild(body);
      body.insertAdjacentHTML('beforeend', `
        <div class="proj-row" data-project-id="p1"><span class="proj-status"><span class="proj-dot idle"></span></span></div>
        <div class="proj-row" data-project-id="p2"><span class="proj-dot"></span></div>
        <div class="proj-row" data-project-id="gone"><span class="proj-dot"></span></div>
        <div class="tcard" data-project-id="p1" data-track-key="general"><div class="tcard-h"><span class="proj-dot"></span></div></div>
        <div class="tcard" data-project-id="p1" data-track-key="t1"><div class="tcard-h"><span class="proj-dot"></span></div></div>
        <div class="tcard" data-project-id="nope" data-track-key="t1"><div class="tcard-h"><span class="proj-dot"></span></div></div>
        <div class="pane-session" data-session-id="s3"><span class="session-status-dot"></span><button class="pane-pin" aria-pressed="false"></button></div>
        <div class="tcard-session" data-session-id="s1"><span class="session-status-dot running"></span></div>
        <div class="pane-session" data-session-id="unknown"><span class="session-status-dot"></span></div>`);
      const shot = (label: string): void => d.snap(label, { html: d.html(body) });
      await d.call('updateProjectStatusDots');
      shot('quiet');
      w.running.add('s3');
      w.sessionBusyState!.set('s3', true);
      w.attentionSessions!.add('s1');
      w.woke.add('p2');
      (d.consts.projectsUi as Json).selectedProjectId = 'p1';
      d.document.getElementById('project-viewer')!.innerHTML = '<div class="ws-title-line"></div>';
      (w.sessionMap.get('s3') as Json).starred = 0;
      await d.call('updateProjectStatusDots');
      shot('working, attention, woke');
      (d.consts.projectsUi as Json).snoozedKey = 'p1,p2,p3';
      w.omit.add('refreshSessionsBar');
      await d.call('updateProjectStatusDots');
      d.snap('same snoozed key, no sessions bar');
      w.searchMatchIds = new Set();
      await d.call('updateProjectStatusDots');
      d.snap('searching: the full tree');
    },
  },
};
