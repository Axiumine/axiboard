// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the helper scenarios (helpers.fixtures.ts) run in: the demo tree, the globals the helpers read and how a step names what it sees.
/// <reference lib="dom" />

import { isIterable, isNodeLike, dataOf, jsonList, element } from '../read';
import type { World, Driver } from './helpers-types';
import { need } from '../../need-value';

export const NOW = Date.UTC(2026, 0, 1, 12);

export const HOME = '/work/demo';

const HOUR = 3_600_000;

export type Json = Record<string, unknown>;

export const PAGE_BODY = '<div id="project-viewer"></div><div id="main"></div>';

/** The names of the World that are page globals the helpers read (all but the knobs and the effects log). */
export const GLOBAL_NAMES = [
  'cachedProjectTree',
  'cachedProjectTreeAll',
  'showArchived',
  'searchMatchIds',
  'activeSessionId',
  'activePtyIds',
  'attentionSessions',
  'responseReadySessions',
  'sessionBusyState',
  'sessionSubagentState',
  'openSessions',
  'tasksByPath',
  'sidebarBridge',
  'sessionMap',
  'refreshProjectViews',
  'noteScreen',
  'stoppedSessionShown',
  'showStoppedSession',
  'showSession',
  'schedulesForProject',
  'scheduleChipHtml',
  'resolveDefaultSessionOptions',
  'launchNewSession',
  'showNewSessionMenu',
  'isSessionRunning',
  'sessionEventTime',
  'projectWokeAt',
  'syncProjectSide',
  'applyProjectSubline',
  'refreshProjectDrawers',
  'projectSnoozedKey',
  'renderProjectList',
  'refreshSessionsBar',
  'forgetTerminalHistory',
  'isDismissibleSession',
  'dismissSession',
  'forkSessionInPlace',
  'toggleSessionStar',
  'sessionStarColor',
  'starIconSvg',
  'sessionMemoryElement',
  'paintSessionMemory',
  'selectSession',
  'showContextMenu',
  'sessionMenuItems',
  'renderJsonlText',
  'pollActiveSessions',
  'loadProjects',
  'openFileInWindow',
] as const;

export const OPTIONAL = new Set(['noteScreen', 'stoppedSessionShown', 'schedulesForProject', 'scheduleChipHtml', 'refreshSessionsBar', 'isDismissibleSession', 'renderJsonlText']);

/** A JSON form of anything a scenario returns: nodes by name, functions as '[fn]', Maps and Sets as arrays. */
export function plainValue(value: unknown): unknown {
  return JSON.parse(textOf(value) ?? 'null');
}

/** JSON.stringify of it, which gives nothing for a value with no JSON form. */
function textOf(value: unknown): string | undefined {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (typeof v === 'function') return '[fn]';
    // Maps and Sets made inside the jsdom window are of another realm: test the tag, not instanceof.
    const tag = v && typeof v === 'object' ? {}.toString.call(v) : '';
    if ((tag === '[object Map]' || tag === '[object Set]') && isIterable(v)) return Array.from(v);
    if (isNodeLike(v)) return nodeName(v);
    return v;
  });
}

export const isPageElement = (value: unknown): value is Element => isNodeLike(value) && value instanceof Object && 'localName' in value;

/** An element as a short name: tag, id, classes, session id. */
export function nodeName(el: Element): string {
  const data = dataOf(el);
  const named = data.sessionId || data.projectId || data.trackKey;
  const id = el.id ? '#' + el.id : '';
  const classes = el.className && typeof el.className === 'string' ? '.' + el.className.split(/\s+/).join('.') : '';
  const what = named ? ` ${named}` : '';
  return `[${el.localName}${id}${classes}${what}]`;
}

const ses = (sessionId: string, fields: Json = {}): Json => ({ sessionId, type: 'claude', runtime: 'claude', modified: NOW - HOUR, ...fields });

/** The full project tree (archived sessions included) of the demo. */
export function demoTree(): { projects: Json[] } {
  return {
    projects: [
      {
        id: 'p1',
        name: 'Shop <demo>',
        slug: 'shop',
        root: `${HOME}/shop`,
        defaultCwd: null,
        folders: [
          { path: `${HOME}/shop`, mode: 'in-place' },
          { path: `${HOME}/shop.worktrees/feat`, mode: 'worktree' },
        ],
        sessions: [ses('s1', { name: 'Fix login', messageCount: 4, projectId: 'p1', projectPath: `${HOME}/shop` }), ses('s2', { name: 'Old idea', archived: 1, modified: NOW - 5 * HOUR, projectId: 'p1' })],
        tracks: [
          {
            id: 't1',
            name: 'Cart',
            cwd: `${HOME}/shop.worktrees/feat`,
            cli: 'codex',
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
        id: 'p2',
        name: 'organization & sso',
        slug: 'web',
        root: `${HOME}/web`,
        branchName: 'release',
        sharedBranch: false,
        iconUrl: 'file:///data/project-icons/p2-0123456789abcdef.png',
        folders: [{ path: `${HOME}/web.worktrees/a`, mode: 'worktree' }],
        sessions: [ses('s6', { runtime: 'opencode', aiTitle: 'Docs pass', formerTrackName: 'Old track', modified: NOW - 26 * HOUR, projectId: 'p2' })],
        tracks: [],
      },
      { id: 'p3', name: 'x-ray_vision', slug: 'xray', root: `${HOME}/xray`, branchName: 'main', sessions: [] },
    ],
  };
}

/** The same tree without its archived sessions, as objects of their own (app.js keeps two). */
export function workingTree(all: { projects: Json[] }): { projects: Json[] } {
  const live = (list: unknown): Json[] =>
    jsonList(list)
      .filter((s) => !s.archived)
      .map((s) => ({ ...s }));
  return {
    projects: all.projects.map((p) => ({
      ...p,
      sessions: live(p.sessions),
      ...(p.tracks ? { tracks: jsonList(p.tracks).map((t) => ({ ...t, sessions: live(t.sessions) })) } : {}),
    })),
  };
}

export const project = (id: string, world: World): Json =>
  need(
    jsonList(need(world.cachedProjectTreeAll).projects).find((p) => p.id === id),
    `project ${id}`,
  );

export const track = (p: Json, id: string): Json =>
  need(
    jsonList(p.tracks).find((t) => t.id === id),
    `track ${id}`,
  );

export const session = (world: World, id: string): Json => need(world.sessionMap.get(id), `session ${id}`);

export const firstSession = (tree: Json): Json => need(jsonList(need(jsonList(tree.projects)[0], 'a project').sessions)[0], 'a session');

/** A row of a session in the demo, in the document, ready for the hover scenarios. */
export function hoverable(d: Driver, row: HTMLElement, hover: { on: boolean }): void {
  const matches = row.matches.bind(row);
  Object.assign(row, { matches: (sel: string) => (sel === ':hover' ? hover.on : matches(sel)) });
  d.document.body.appendChild(row);
}

export const rectOf = (row: Element, rect: { left: number; top: number; width: number; height: number }): void => {
  row.getBoundingClientRect = () => ({
    ...rect,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    x: rect.left,
    y: rect.top,
    toJSON() {
      return rect;
    },
  });
};

export const stubPreview = (d: Driver, sizes: { offsetHeight?: number; scrollHeight?: number; clientHeight?: number }): void => {
  const el = element(d.document.querySelector('.session-turn-preview'));
  const text = element(el.querySelector('.session-turn-preview-text'));
  if (sizes.offsetHeight !== undefined) Object.defineProperty(el, 'offsetHeight', { value: sizes.offsetHeight, configurable: true });
  if (sizes.scrollHeight !== undefined) Object.defineProperty(text, 'scrollHeight', { value: sizes.scrollHeight, configurable: true });
  if (sizes.clientHeight !== undefined) Object.defineProperty(text, 'clientHeight', { value: sizes.clientHeight, configurable: true });
};
