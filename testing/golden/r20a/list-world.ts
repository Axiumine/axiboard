// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The world of the sidebar's project list, drawers, order dragging and menus (legacy/projects-view.js,
// "Sidebar: the project list" ... "Sidebar: sessions that belong to no project", "Session lists" and
// "Menus"): the demo data, and a stand-in for every global those sections read from the other classic
// scripts (state of app.js, the helpers and flows of the other parts of projects-view.js, the dialogs of
// other files). Every function of the other scripts records what it was asked in `effects`; the state is
// plain data a scenario can change. The same object serves both sides: on the legacy side its members
// become window globals, on the twin side it is the environment the TypeScript code is built over.
// Made-up demo data only.
/// <reference lib="dom" />
import { createHash } from 'node:crypto';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { PICONS } from '../../../src/renderer/ui/icons';
import { fieldsIn, isList } from '../../../src/common/unknown-values';
import { textOf } from '../../../shared/src/text-of';
import { need } from '../../need-value';
import { callPage, isNodeLike, jsonList } from '../read';
import { BLOG, EMPTY, GLOBAL_NAMES, HOME, LOOSE_FOLDERS, NAP, NOW, OLD, SHOP, WEB, WOKE, defaultProjectsUi, restartSessions } from './list-world-data';
import type { Json } from './list-world-data';

export { NOW, HOME, SHOP, WEB, BLOG, NAP, WOKE, EMPTY, GLOBAL_NAMES };

type Fn = (...args: never[]) => unknown;

export interface World {
  effects: unknown[];
  /** State read by the sections. */
  projectsContent: HTMLElement;
  projectViewer: HTMLElement;
  terminalHeader: HTMLElement;
  shownSearch: () => { query: string; options: object };
  searchMatchIds: Set<string> | null;
  searchExcluded: { query: string | null; sessions: Set<string>; projects: Set<string> };
  cachedProjectTree: { projects: Json[] };
  cachedProjectTreeAll: { projects: Json[] };
  cachedProjects: Json[];
  cachedAllProjects: Json[];
  showArchived: boolean;
  visibleSessionCount: number;
  sessionMaxAgeDays: number;
  activeSessionId: string | null;
  sessionMap: Map<string, Json>;
  responseReadySessions: Set<string>;
  projectsUi: Json;
  PROJECT_WINDOW_TAB_LABELS: Record<string, string>;
  PICONS: typeof PICONS;
  // Knobs.
  running: Set<string>;
  files: Record<string, string>;
  tasksRunning: Record<string, number>;
  runningWork: Record<string, { sessions: Json[]; tasks: Json[]; busy: Json[] }>;
  dismissible: Set<string>;
  foldersOfSessions: Record<string, string>;
  /** The items of the last showContextMenu. */
  lastMenu: unknown;
  promptAnswer: string | null;
  AppTheme: { paint(element: Element): void } | undefined;
  // Functions of the other scripts.
  projectSessionsAll(project: Json): Json[];
  groupState(sessions: Json[]): string;
  [fn: string]: unknown;
}

export interface Scenario {
  results?: Record<string, unknown>;
  confirm?: boolean;
  run(d: Driver): Promise<void>;
}

export interface Driver {
  world: World;
  /** Calls a page global function by name (inside the page's act), and what it returns once settled. */
  call(name: string, ...args: unknown[]): Promise<unknown>;
  /** Starts a page global function that waits for the user (a dialog): `done` settles with its answer. */
  start(name: string, ...args: unknown[]): Promise<{ done: Promise<unknown> }>;
  click(selector: string): Promise<void>;
  contextmenu(selector: string): Promise<{ prevented: boolean }>;
  keydown(selector: string, key: string): Promise<void>;
  change(selector: string, value: string): Promise<void>;
  /** Fires a drag event on an element; `clientY` is where the pointer is, `related` the element the pointer goes to. */
  drag(selector: string, type: string, options?: { clientY?: number; related?: string | null }): Promise<{ prevented: boolean; data: Json }>;
  /** Dispatches a bubbling `Event` of `type` on the document (a key or a click elsewhere). */
  tick(ms: number): Promise<void>;
  settle(): Promise<void>;
  /** Records the list's HTML, the api calls, the effects, the alerts and what `extra` says. */
  snap(label: string, extra?: unknown, selector?: string): void;
}

const isMap = (value: unknown): value is Map<unknown, unknown> => value instanceof Map;
const isSet = (value: unknown): value is Set<unknown> => value instanceof Set;

/** `<tag#id.class.class>`: how the goldens write a node. */
function nodeLabel(el: Element): string {
  const name = (el.tagName || '#node').toLowerCase();
  const id = el.id ? `#${el.id}` : '';
  const classes = typeof el.className === 'string' && el.className ? `.${el.className.split(/\s+/).join('.')}` : '';
  return `<${name}${id}${classes}>`;
}

/** A session, a project or a track by its name alone; null for anything else. */
function namedLabel(v: object, o: Record<string, unknown>): string | null {
  if (typeof o.sessionId === 'string' && !Array.isArray(v)) return `<session ${o.sessionId}>`;
  if (typeof o.id !== 'string' || !Array.isArray(o.sessions)) return null;
  return o.root !== undefined ? `<project ${o.id}>` : `<track ${o.id}>`;
}

/** A Map, a Set, a list, a Date or a record with each of its values walked. */
function walkedObject(v: object, o: Record<string, unknown>, walk: (x: unknown) => unknown): unknown {
  if (isMap(v)) return { map: [...v].map(([k, x]) => [k, walk(x)]) };
  if (isSet(v)) return { set: [...v].map((x) => walk(x)) };
  if (isList(v)) return v.map((x) => walk(x));
  if (v instanceof Date) return v.toISOString();
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, walk(x)]));
}

export const plainValue = (value: unknown): unknown => {
  const seen = new WeakSet<object>();
  const walk = (v: unknown, depth: number): unknown => {
    if (v === undefined) return '<undefined>';
    if (typeof v === 'function') return '[fn]';
    if (v === null || typeof v !== 'object') return v;
    if (isNodeLike(v)) return nodeLabel(v);
    const o = fieldsIn(v);
    const named = namedLabel(v, o);
    if (named !== null) return named;
    if (seen.has(v) || depth > 6) return '[deep]';
    seen.add(v);
    const out = walkedObject(v, o, (x) => walk(x, depth + 1));
    seen.delete(v);
    return out;
  };
  return walk(value, 0);
};

// nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- SHA-1 only shortens an icon's SVG for the golden file, and secures nothing
const hash = (text: string): string => `svg:${createHash('sha1').update(text).digest('hex').slice(0, 8)}`;

/** A menu's rows: items, and what a menu leaves out (null, false, undefined). */
type MenuRows = (Json | null | false | undefined)[];
const isMenuRows = (value: unknown): value is MenuRows => isList(value) && value.every((row) => !row || typeof row === 'object');
function menuRows(value: unknown): MenuRows {
  if (!isMenuRows(value)) throw new TypeError(`not a menu: ${String(value)}`);
  return value;
}

/** A menu as plain data: labels, flags, hashed icons, whether each row has a click, submenus in place. */
export function plainMenu(items: unknown): unknown[] {
  return menuRows(items).map((entry): unknown => {
    if (!entry) return entry === undefined ? '<undefined>' : entry;
    const { onClick, submenu, side, icon, ...rest } = entry as Json & { side?: Json; submenu?: unknown; onClick?: unknown; icon?: unknown };
    const out: Json = { ...rest };
    // The legacy rows had no words that are read once they are drawn.
    delete out.hintLater;
    if (icon) out.icon = hash(textOf(icon));
    if (onClick !== undefined) out.click = typeof onClick === 'function' ? 'fn' : onClick;
    if (side) {
      const { onClick: sideClick, icon: sideIcon, ...sideRest } = side as Json & { onClick?: unknown; icon?: unknown };
      out.side = { ...sideRest, ...(sideIcon ? { icon: hash(textOf(sideIcon)) } : {}), click: typeof sideClick === 'function' ? 'fn' : sideClick };
    }
    if (submenu) out.submenu = plainMenu(submenu);
    return out;
  });
}

/** The row of a menu labelled `labels[0]`, then in its submenu the one labelled `labels[1]`, and so on. */
export function menuItem(items: unknown, ...labels: string[]): Json {
  let level = menuRows(items);
  let found: Json | undefined;
  for (const label of labels) {
    found = level.find((item): item is Json => !!item && item.label === label);
    if (!found) throw new Error(`no menu item "${label}" in ${JSON.stringify(plainMenu(level).map((i) => (i ? fieldsIn(i).label : undefined)))}`);
    level = menuRows(found.submenu ?? []);
  }
  return need(found, 'menu item');
}

/** Calls the click of a menu row; resolves when it has finished. */
export function pressItem(items: unknown, ...labels: string[]): Promise<unknown> {
  return new Promise((resolve) => {
    const item = menuItem(items, ...labels);
    if (!item.onClick) throw new Error(`menu item ${labels.join(' > ')} has no click`);
    resolve(callPage(item, 'onClick'));
  });
}

/** The state a scenario starts from: the same on both sides. */
export function createWorld(document: Document): World {
  restartSessions();
  const effects: unknown[] = [];
  const rec = (name: string, ...args: unknown[]): void => {
    effects.push({ name, args: args.map(plainValue) });
  };
  const recorder =
    <R>(name: string, answer?: (...args: never[]) => R) =>
    (...args: never[]): R | undefined => {
      rec(name, ...args);
      return answer ? answer(...args) : undefined;
    };
  const projectsContent = document.createElement('div');
  projectsContent.id = 'projects-content';
  document.body.appendChild(projectsContent);
  const projectViewer = document.createElement('div');
  projectViewer.id = 'project-viewer';
  projectViewer.style.display = 'none';
  document.body.appendChild(projectViewer);
  const terminalHeader = document.createElement('div');
  terminalHeader.id = 'terminal-header';
  document.body.appendChild(terminalHeader);

  const tree = { projects: [SHOP(), WEB(), BLOG(), NAP(), OLD()] };
  const folders = LOOSE_FOLDERS();
  const world: World = {
    effects,
    projectsContent,
    projectViewer,
    terminalHeader,
    shownSearch: () => ({ query: '', options: {} }),
    searchMatchIds: null,
    searchExcluded: { query: null, sessions: new Set(), projects: new Set() },
    cachedProjectTree: tree,
    cachedProjectTreeAll: tree,
    cachedProjects: folders,
    cachedAllProjects: folders,
    showArchived: false,
    visibleSessionCount: 4,
    sessionMaxAgeDays: 3,
    activeSessionId: null,
    sessionMap: new Map(),
    responseReadySessions: new Set(),
    projectsUi: defaultProjectsUi(),
    PROJECT_WINDOW_TAB_LABELS: { overview: 'Overview', plan: 'Plan', todos: 'Todos', files: 'Files', git: 'GitHub', knowledge: 'Node Knowledge', env: 'Env', settings: 'Settings' },
    PICONS,
    running: new Set(['a1', 'c15']),
    files: {},
    tasksRunning: {},
    runningWork: {},
    dismissible: new Set(),
    foldersOfSessions: {},
    lastMenu: null,
    promptAnswer: null,
    AppTheme: undefined,

    projectSessionsAll: (project: Json) => [...jsonList(project.sessions || []), ...jsonList(project.tracks || []).flatMap((t) => jsonList(t.sessions || []))],
    sessionEventTime: (s: Json) => Number(s.event || 0),
    sessionState: (s: Json) => (typeof s.state === 'string' ? s.state : ''),
    fileContent: (project: Json, name: string) => world.files[`${textOf(project.id)}/${name}`] ?? null,
    archivedCounts: () => ({ phases: 0, phasesDone: 0, todos: 0, todosDone: 0 }),
    groupState: (sessions: Json[]) => {
      let best = '';
      for (const s of sessions) {
        if (s.state === 'attention') return 'attention';
        if (s.state === 'running') best = 'running';
      }
      return best;
    },
    runningTasksFor: (project: Json) => world.tasksRunning[String(project.id)] || 0,
    findTreeProject: (id: string) => world.cachedProjectTreeAll.projects.find((p) => p.id === id) || null,
    starIconSvg: (filled: boolean, size = 14) => `<svg class="star" data-filled="${filled}" width="${size}" height="${size}"></svg>`,
    markButtonHtml: (project: Json, size = 28) => `<button type="button" class="proj-mark-btn" title="Change icon" data-size="${size}">${String(project.name).slice(0, 1)}</button>`,
    stateDot: (state: string, extra = '') => `<span class="proj-dot ${state} ${extra}"></span>`,
    projectDotState: (project: Json) => {
      const sessions = world.projectSessionsAll(project);
      if (project.snoozedUntil && Date.parse(textOf(project.snoozedUntil)) <= NOW && !project.woken) return 'woke';
      return world.groupState(sessions);
    },
    isSessionRunning: (id: string) => world.running.has(id),
    buildSessionRow: (project: Json, s: Json, options: { className?: string; showTrack?: boolean } = {}) => {
      const row = document.createElement('div');
      row.className = options.className || 'pane-session';
      row.dataset.sessionId = String(s.sessionId);
      row.draggable = false;
      const title = document.createElement('span');
      title.className = 'pane-row-title';
      title.textContent = `${textOf(s.sessionId)}${options.showTrack === false ? '' : ' +track'}${s.archived ? ' (archived)' : ''}`;
      row.appendChild(title);
      const archive = document.createElement('button');
      archive.type = 'button';
      archive.className = 'pane-row-archive';
      archive.textContent = 'x';
      row.appendChild(archive);
      row.dataset.projectOfRow = String(project.id);
      return row;
    },
    // The same two as React components (the list renders its rows in its React tree), giving the same markup.
    SessionRow: ({ project, session: s, className, showTrack, extraClass, rowProps, noArchive, children }: { project: Json; session: Json; className?: string; showTrack?: boolean; extraClass?: string; rowProps?: Json; noArchive?: boolean; children?: ReactNode }) =>
      createElement(
        'div',
        {
          className: (className || 'pane-session') + (extraClass ? ` ${extraClass}` : ''),
          'data-session-id': String(s.sessionId),
          draggable: 'false',
          'data-project-of-row': String(project.id),
          ...rowProps,
        },
        createElement('span', { className: 'pane-row-title' }, `${textOf(s.sessionId)}${showTrack === false ? '' : ' +track'}${s.archived ? ' (archived)' : ''}`),
        noArchive ? null : createElement('button', { type: 'button', className: 'pane-row-archive' }, 'x'),
        children,
      ),
    ArchivedSection: ({ project, sessions, sectionKey, options }: { project: Json; sessions: Json[]; sectionKey: string; options: Json }) => createElement('div', { className: 'pane-archived', 'data-key': sectionKey }, `Archived ${sessions.length} of ${textOf(project.id)} ${JSON.stringify(options)}`),
    archivedSessionsOf: (project: Json) => jsonList(project.archivedSessions || []),
    buildArchivedSection: (project: Json, sessions: Json[], key: string, options: Json) => {
      const el = document.createElement('div');
      el.className = 'pane-archived';
      el.dataset.key = key;
      el.textContent = `Archived ${sessions.length} of ${textOf(project.id)} ${JSON.stringify(options)}`;
      return el;
    },
    currentProjectTree: () => (world.showArchived ? world.cachedProjectTreeAll : world.cachedProjectTree),
    projectSearchResults: (projects: Json[], o: { matchIds: Set<string>; excludedProjects: Set<string>; excludedSessions: Set<string> }) =>
      projects
        .filter((p) => !o.excludedProjects.has(String(p.id)))
        .map((project) => ({ project, sessions: world.projectSessionsAll(project).filter((s) => o.matchIds.has(String(s.sessionId)) && !o.excludedSessions.has(String(s.sessionId))) }))
        .filter((r) => r.sessions.length),
    loadProjects: recorder('loadProjects'),
    showNewProjectDialog: recorder('showNewProjectDialog'),
    loadProjectFiles: (project: Json, options: { names: string[] }) => {
      rec('loadProjectFiles', project.id, options);
      for (const name of options.names) world.files[`${textOf(project.id)}/${name}`] = name === 'todos.md' ? '- [ ] a\n- [x] b\n' : '## [x] Phase 1: One\n- [x] a\n\n## Phase 2: Two\n- [ ] b\n';
      return Promise.resolve();
    },
    projectSnoozedKey: (projects: Json[]) =>
      projects
        .filter((p) => p.snoozedUntil)
        .map((p) => p.id)
        .join(','),
    armProjectWakeTimer: recorder('armProjectWakeTimer', (projects: Json[]) => projects.length),
    isProjectSnoozed: (project: Json) => !!project.snoozedUntil && Date.parse(textOf(project.snoozedUntil)) > NOW && project.status !== 'done',
    leaveOutOfSearch: recorder('leaveOutOfSearch'),
    chooseProjectIcon: recorder('chooseProjectIcon'),
    showNewSessionPopover: recorder('showNewSessionPopover'),
    selectSession: recorder('selectSession'),
    saveProjectsUi: recorder('saveProjectsUi'),
    projectForSession: (s: Json) => {
      const projects = world.cachedProjectTreeAll.projects;
      for (const project of projects) {
        const all = world.projectSessionsAll(project);
        if (all.some((x) => x.sessionId === s.sessionId) || jsonList(project.archivedSessions || []).some((x) => x.sessionId === s.sessionId)) return { project, byCwd: false };
      }
      return null;
    },
    selectedProject: () => world.cachedProjectTreeAll.projects.find((p) => p.id === world.projectsUi.selectedProjectId) || null,
    setActiveSession: (id: string | null) => {
      rec('setActiveSession', id);
      world.activeSessionId = id;
    },
    updateProjectStatusDots: recorder('updateProjectStatusDots'),
    setProjectTab: recorder('setProjectTab'),
    rememberProjectOverview: recorder('rememberProjectOverview'),
    showRememberedProjectView: recorder('showRememberedProjectView'),
    noteScreen: recorder('noteScreen'),
    trackColors: (_project: Json, track: Json | null) => ({ fg: track ? `#${String(track.id).padEnd(3, '0').slice(0, 3)}` : '#999' }),
    launchFromTrack: recorder('launchFromTrack'),
    launchTargetFor: (project: Json, track: Json | null = null) => ({ projectPath: track?.cwd || project.defaultCwd || project.root, projectId: project.id, trackId: track ? track.id : null, projectName: project.name }),
    currentLaunchIndex: () => ({ index: true }),
    launchGroupOf: (s: Json) => (s.launchedBy ? { key: `by:${textOf(s.launchedBy)}`, label: `By ${textOf(s.launchedBy)}` } : { key: 'none', label: 'Not launched', last: true }),
    launchMenuItems: (s: Json) => (s.launchedBy ? [{ label: `Launched by ${textOf(s.launchedBy)}`, onClick: () => rec('launchMenuItem', s.sessionId) }] : []),
    splitMenuItems: (s: Json) => (s.type === 'terminal' ? [] : [{ label: 'Open in split', splitItem: true, onClick: () => rec('split', s.sessionId) }]),
    launchTerminalSession: recorder('launchTerminalSession'),
    resolveDefaultSessionOptions: (target: Json) => {
      rec('resolveDefaultSessionOptions', target);
      return Promise.resolve({ model: 'demo' });
    },
    launchNewSession: recorder('launchNewSession'),
    showNewSessionDialog: recorder('showNewSessionDialog'),
    openProjectTabWindow: recorder('openProjectTabWindow'),
    promptNewTrack: recorder('promptNewTrack'),
    showSquadDialog: recorder('showSquadDialog'),
    openProjectNote: recorder('openProjectNote'),
    renameProjectFlow: recorder('renameProjectFlow'),
    showScheduleDialog: recorder('showScheduleDialog'),
    snoozeMenuItems: (project: Json) => (project.snoozedUntil ? [{ label: 'Wake now', onClick: () => rec('wakeProject', project.id) }] : [{ label: 'Snooze', submenu: [{ label: 'Later today', onClick: () => rec('snoozeProject', project.id) }] }]),
    stopAllInProject: recorder('stopAllInProject'),
    toggleProjectDone: recorder('toggleProjectDone'),
    removeProjectFlow: recorder('removeProjectFlow'),
    runningWorkInProject: (project: Json) => world.runningWork[String(project.id)] || { sessions: [], tasks: [], busy: [] },
    anyRunningWork: (work: { sessions: unknown[]; tasks: unknown[]; busy: unknown[] }) => !!(work.sessions.length || work.tasks.length || work.busy.length),
    sessionsOfTrack: (project: Json, trackKey: string) => jsonList(project.tracks || []).find((t) => t.id === trackKey)?.sessions || [],
    openSession: recorder('openSession'),
    showTrackInDrawer: recorder('showTrackInDrawer'),
    renameTrackFlow: recorder('renameTrackFlow'),
    toggleTrackDone: recorder('toggleTrackDone'),
    deleteTrackFlow: recorder('deleteTrackFlow'),
    pathBasename: (p: string) => p.split('/').filter(Boolean).pop() || p,
    isPathInside: (child: string, root: string) => child === root || child.startsWith(`${root}/`),
    sessionTitle: (s: Json) => String(s.name || s.summary || s.sessionId),
    persistTerminalSession: recorder('persistTerminalSession'),
    confirmAndStopSession: recorder('confirmAndStopSession'),
    showResumeSessionDialog: recorder('showResumeSessionDialog'),
    forkSession: recorder('forkSession'),
    clearUnread: recorder('clearUnread'),
    markUnread: recorder('markUnread'),
    refreshSidebar: recorder('refreshSidebar'),
    showJsonlViewer: recorder('showJsonlViewer'),
    toggleSessionStar: recorder('toggleSessionStar'),
    renameSessionFlow: recorder('renameSessionFlow'),
    isDismissibleSession: (id: string) => world.dismissible.has(id),
    dismissSession: recorder('dismissSession'),
    toggleArchiveSession: recorder('toggleArchiveSession'),
    attachFolderFlow: recorder('attachFolderFlow'),
    showContextMenu: (items: unknown, position: unknown) => {
      world.lastMenu = items;
      rec('showContextMenu', { items: plainMenu(items), position });
    },
    showPromptDialog: (options: Json) => {
      rec('showPromptDialog', options);
      return Promise.resolve((world.promptAnswer as string | null | undefined) ?? null);
    },
    forgetTerminalHistory: recorder('forgetTerminalHistory'),
  };
  for (const project of tree.projects) for (const s of world.projectSessionsAll(project)) world.sessionMap.set(String(s.sessionId), s);
  for (const folder of folders) for (const s of jsonList(folder.sessions)) world.sessionMap.set(String(s.sessionId), s);
  return world;
}

export type { Fn };
