// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A made-up session map, and the doubles of what it calls in the rest of the app, for the tests of this folder.
import { vi } from 'vitest';
import type { MapFacts } from '../../../../shared/src/session-map/tree';
import type { MapQuestion, MapSession, MapThing } from '../../../../shared/src/session-map/types';
import { partly } from '../../../../testing/stand-in';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import type { AppSession } from '../../app/shell/state';
import { agentsData } from '../agent-profiles/agents-view-state';
import type { PProject } from '../projects/types';
import { NO_FILTERS } from '../../../../shared/src/session-map/filters';
import { setMapPlace } from './map-place';

export const NOW = Date.UTC(2026, 11, 31, 12);
const MINUTE = 60_000;

const SHOP = { id: 'shop', name: 'Fernwood Shop' };
const API = { id: 'api', name: 'Tidewater API' };

export const session = (id: string, minutes: number, over: Partial<MapSession> = {}): MapSession => ({
  id,
  title: `Title of ${id}`,
  project: SHOP,
  state: 'idle',
  track: null,
  agent: null,
  squad: null,
  cli: 'claude',
  model: null,
  startedAt: NOW - minutes * MINUTE - MINUTE,
  at: NOW - minutes * MINUTE,
  messages: 0,
  context: null,
  memory: null,
  pullRequest: null,
  from: null,
  origin: { kind: 'user', name: 'You' },
  ...over,
});

const question = (id: string, sessionId: string, over: Partial<MapQuestion> = {}): MapQuestion => ({ id, sessionId, agent: { id: 'dba', name: 'Database' }, cli: 'codex', text: 'Which columns hold money?', at: NOW - 5 * MINUTE, outcome: 'answered', ...over });
const thing = (id: string, sessionId: string, over: Partial<MapThing> = {}): MapThing => ({ id, sessionId, kind: 'file', name: `${id}.ts`, place: `/work/shop/src/${id}.ts`, note: '2 changes', at: NOW - 3 * MINUTE, ...over });

/** One tree with every kind of card, one that came from a session that is gone, and a session alone. */
export const FACTS: MapFacts = {
  sessions: [
    session('lead', 1, { state: 'working', track: 'Checkout', messages: 40, model: 'claude-opus-5-6', context: 91_000, memory: 420_000_000, pullRequest: 12 }),
    session('helper', 2, { project: API, state: 'ready', agent: { id: 'dba', name: 'Old name' }, squad: 'Data', from: { sessionId: 'lead', link: 'started' } }),
    session('deep', 3, { project: API, state: 'stopped', cli: 'terminal', agent: { id: 'gone', name: 'Retired' }, from: { sessionId: 'helper', link: 'continued' }, startedAt: null, at: null }),
    session('lost', 30, { from: { sessionId: 'nowhere', link: 'asked', title: 'A session of last year' } }),
    session('alone', 60, { project: { id: null, name: 'No project' }, state: 'stopped', origin: { kind: 'schedule', name: 'Nightly' } }),
  ],
  questions: [question('ask', 'lead'), question('wait', 'helper', { agent: { id: null, name: 'Gone agent' }, outcome: 'waiting' })],
  things: [
    thing('cart', 'lead'),
    thing('notes', 'lead', { kind: 'document', name: 'notes.md', place: '/elsewhere/notes.md', at: null }),
    thing('site', 'lead', { kind: 'page', name: 'localhost:4780', place: 'http://localhost:4780', note: 'node' }),
    thing('more', 'lead', { kind: 'more', name: '3 more files', place: '' }),
  ],
};

const projectOf = (id: string, name: string, root: string): PProject => partly<PProject>({ id, name, root, folders: [], tracks: [{ id: 't1', name: 'Checkout', sessions: [] }] });
export const SHOP_PROJECT = projectOf('shop', 'Fernwood Shop', '/work/shop');
export const API_PROJECT = projectOf('api', 'Tidewater API', '/work/api');
const PROJECTS = [SHOP_PROJECT, API_PROJECT];
const PROJECT_OF: Readonly<Record<string, PProject>> = { lead: SHOP_PROJECT, lost: SHOP_PROJECT, helper: API_PROJECT, deep: API_PROJECT };

/** The sessions as the lists of the window have them. */
export const LISTED: readonly AppSession[] = FACTS.sessions.map(({ id }) => partly<AppSession>({ sessionId: id, trackId: id === 'lead' ? 't1' : null, origin: null }));

const projectForSession = (one?: AppSession | null): { project: PProject } | null => {
  const project = PROJECT_OF[one?.sessionId ?? ''];
  return project ? { project } : null;
};

/** In the place of the project helpers (../projects/helpers-island). */
export const helpers = {
  projectForSession,
  findTreeProject: (id: unknown): PProject | null => PROJECTS.find((project) => project.id === id) ?? null,
  sessionTitle: (one: AppSession): string => `Title of ${one.sessionId}`,
  sessionActivity: (one: AppSession): string => (one.sessionId === 'lead' ? 'running' : 'stopped'),
  markHtml: (project: PProject, size: number): string => `<i class="mark" data-size="${size}">${project.name}</i>`,
};

/** What opens in the rest of the app. */
export const pages = {
  isMapOwnWindow: vi.fn(() => false),
  projectWindow: vi.fn<() => { projectId: string } | null>(() => null),
  showProjectHere: vi.fn(() => Promise.resolve()),
  selectSession: vi.fn(() => Promise.resolve()),
  openAgentPage: vi.fn(),
  showSessionChanges: vi.fn(),
  revealInProjectTree: vi.fn(() => Promise.resolve()),
};

/** The menus of the rest of the app, each one row that says whose it is. */
export const menus = {
  sessionMenuItems: (one: AppSession) => [{ label: `menu of session ${one.sessionId}` }],
  projectMenuItems: (project: PProject) => [{ label: `menu of project ${project.id}` }],
  agentMenuItems: (id: string | null) => (id ? [{ label: `menu of agent ${id}` }] : []),
  explorerMenuItems: (project: PProject, root: string, item: { name: string; relativePath: string; type: string }) => [{ label: `menu of ${item.type} ${item.relativePath} (${item.name}) in ${root} of ${project.id}` }],
};

const listeners = { projects: new Set<() => void>(), handoffs: new Set<() => void>(), actions: new Set<(action: unknown, args: unknown) => void>() };
const heard =
  <F>(set: Set<F>) =>
  (listener: F): (() => void) => {
    set.add(listener);
    return () => set.delete(listener);
  };

const calls = {
  getSessionMap: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  openProjectWindow: vi.fn(() => Promise.resolve(true)),
  openSessionWindow: vi.fn(() => Promise.resolve(true)),
  openWebWindow: vi.fn(() => Promise.resolve(true)),
  openFileWindow: vi.fn(() => Promise.resolve(true)),
  openExternal: vi.fn(() => Promise.resolve(true)),
  runInMainWindow: vi.fn(() => Promise.resolve(true)),
  writeClipboard: vi.fn<(text: string) => void>(),
  getWindowOnTop: vi.fn(() => Promise.resolve(false)),
};
export const api = { ...calls, onProjectsChanged: heard(listeners.projects), onHandoffsChanged: heard(listeners.handoffs), onTabWindowAction: heard(listeners.actions) };

export const say = {
  projectsChanged: (): void => listeners.projects.forEach((listener) => listener()),
  handoffsChanged: (): void => listeners.handoffs.forEach((listener) => listener()),
  windowAction: (action: unknown): void => listeners.actions.forEach((listener) => listener(action, [])),
};

const AGENT = partly<AgentProfileRow>({ id: 'dba', name: 'Database expert', role: 'Knows the schema', icon: 'database', color: 'teal', status: 'active' });

/** Everything as at the start, before each test. */
export function startAgain(): void {
  for (const set of Object.values(listeners)) set.clear();
  for (const double of [...Object.values(calls), ...Object.values(pages)]) double.mockClear();
  calls.getSessionMap.mockReset().mockResolvedValue({ questions: [], things: [], from: {}, models: {}, titles: {} });
  pages.isMapOwnWindow.mockReturnValue(false);
  pages.projectWindow.mockReturnValue(null);
  Object.assign(window, { api });
  agentsData.set({ status: 'ready', rows: [AGENT], error: '' });
  setMapPlace({ isOpen: false, mode: 'map', filters: NO_FILTERS, chosen: null, isBeside: false, page: null, share: 46 });
  localStorage.clear();
}
