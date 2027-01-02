// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// helpers.ts, the cases the golden scenarios of the helpers do not reach: a tree, a project or a session that has little in it, an
// environment without the state of the shell, the file manager's name, and the status dots of rows that React owns.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { first } from '../../../../testing/must';

const mocks = vi.hoisted(() => ({
  isReactOwned: vi.fn(),
  bumpSessionRowStatus: vi.fn(),
  batchListUpdates: vi.fn((run: () => void) => {
    run();
  }),
  views: Object.fromEntries<unknown>([]),
  stars: new WeakMap<object, string>(),
}));

vi.mock('./session-row', () => ({
  bumpSessionRowStatus: mocks.bumpSessionRowStatus,
  createSessionRowViews: () => mocks.views,
  isReactOwned: mocks.isReactOwned,
  keepStarColor: (pin: object, color: string) => mocks.stars.set(pin, color),
}));
vi.mock('./list-model', () => ({ batchListUpdates: mocks.batchListUpdates }));
vi.mock('./archive-session', () => ({ toggleSessionArchive: vi.fn() }));
vi.mock('../../theme/paint', () => ({ currentPainter: () => ({ style: (style: object) => style }) }));
vi.mock('../../app/mount', () => ({ mountIsland: vi.fn() }));

import { setSessionAwaiting } from '../../state/session-awaiting';
import { createProjectHelpers, sessionRowViewsOf } from './helpers';
import type { HelpersEnv } from './env';
import type { PProject, PSession } from './types';
import { partly, unchecked } from '../../../../testing/stand-in';
import type { ProjectsUi } from './types';

const session = (sessionId: string, extra: Record<string, unknown> = {}): PSession => ({ sessionId, ...extra });
const project = (id: string, extra: Record<string, unknown> = {}): PProject => ({ id, name: id.toUpperCase(), root: `/demo/${id}`, sessions: [], tracks: [], ...extra });

function makeEnv(extra: Record<string, unknown> = {}): HelpersEnv {
  return partly<HelpersEnv>({
    cachedProjectTree: { projects: [] },
    cachedProjectTreeAll: { projects: [] },
    showArchived: false,
    searchMatchIds: null,
    projectsUi: partly<ProjectsUi>({ navigationByProject: new Map(), selectedProjectId: null, snoozedKey: 'none', archivedOpen: {} }),
    sessionMap: new Map(),
    tasksByPath: new Map(),
    attentionSessions: new Set(),
    responseReadySessions: new Set(),
    sessionBusyState: new Map(),
    sessionSubagentState: undefined,
    isSessionRunning: () => false,
    sessionEventTime: (s: PSession) => Number(s.t ?? 0),
    selectSession: vi.fn(),
    showContextMenu: vi.fn(),
    sessionMenuItems: vi.fn(() => []),
    refreshProjectDrawers: vi.fn(),
    projectSnoozedKey: () => 'none',
    renderProjectList: vi.fn(),
    syncProjectSide: vi.fn(),
    applyProjectSubline: vi.fn(),
    refreshSessionsBar: undefined,
    projectWokeAt: () => null,
    ...extra,
  });
}

const hover = { hideSessionHoverPreview: vi.fn(), attachSessionHoverPreview: vi.fn() };
const make = (env: HelpersEnv): ReturnType<typeof createProjectHelpers> => createProjectHelpers(env, partly({}), unchecked(hover));

beforeEach(() => {
  vi.clearAllMocks();
  document.body.replaceChildren();
  mocks.isReactOwned.mockReturnValue(false);
});

afterEach(() => {
  delete unchecked<{ api?: unknown }>(window).api;
});

describe('the state of the shell is not there', () => {
  test("a session's state names the global it lacks, as a bare read of it did", () => {
    const lacking = make(makeEnv({ attentionSessions: undefined, responseReadySessions: undefined, sessionBusyState: undefined }));
    expect(() => lacking.sessionState(session('s'))).toThrow('attentionSessions is not defined');
    expect(() => lacking.sessionActivity(session('s'))).toThrow(ReferenceError);
    const noBusy = make(makeEnv({ sessionBusyState: undefined, isSessionRunning: () => true }));
    expect(() => noBusy.sessionActivity(session('s'))).toThrow('sessionBusyState is not defined');
    const noReady = make(makeEnv({ responseReadySessions: undefined }));
    expect(() => noReady.sessionActivity(session('s'))).toThrow('responseReadySessions is not defined');
  });
});

test('a session that awaits something is not finished: after its work, before unread, and only while it runs', () => {
  const has = (...ids: string[]) => new Set(ids);
  const h = make(makeEnv({ attentionSessions: has('asks'), responseReadySessions: has('asks', 'works', 'awaits', 'gone'), sessionBusyState: new Map([['works', true]]), sessionSubagentState: new Map([['agents', true]]), isSessionRunning: (id: string) => id !== 'gone' }));
  const ids = ['asks', 'works', 'agents', 'awaits', 'gone'];
  for (const id of ids) setSessionAwaiting(id, { since: 1, until: 2, for: [] }, null);
  expect(ids.map((id) => h.sessionActivity(session(id)))).toEqual(['attention', 'running', 'subagent', 'awaiting', 'ready']);
  for (const id of ids) setSessionAwaiting(id, null, null);
  expect(h.sessionActivity(session('awaits'))).toBe('ready');
});

describe('what the helpers do with a project, a tree or a session that has little in it', () => {
  test("forgetting a destroyed session keeps a tab that was not the session's", () => {
    const env = makeEnv();
    const h = make(env);
    const state = { tab: 'overview', sessionId: 's1' };
    env.projectsUi.navigationByProject.set('p1', state);
    h.forgetProjectSessionState('s1');
    expect(state).toEqual({ tab: 'overview', sessionId: null });
  });

  test('the file manager is named for the platform, and is File Manager where the page does not say', () => {
    const h = make(makeEnv());
    expect(h.fileManagerName()).toBe('File Manager');
    for (const [platform, name] of [
      ['darwin', 'Finder'],
      ['win32', 'Explorer'],
      ['linux', 'File Manager'],
    ] as const) {
      unchecked<{ api: { platform: string } }>(window).api = { platform };
      expect(h.fileManagerName()).toBe(name);
    }
  });

  test('archived sessions come from the full tree, or from the project itself, whatever the project has', () => {
    const archived = (id: string, t: number): PSession => session(id, { archived: true, t });
    const full = project('p1', { sessions: [archived('g', 1), session('live')], tracks: [{ id: 't1', sessions: [archived('x', 5)] }, { id: 't2' }] });
    const h = make(makeEnv({ cachedProjectTreeAll: { projects: [full] } }));
    expect(h.archivedSessionsOf(project('p1')).map((s) => s.sessionId)).toEqual(['x', 'g']);
    expect(h.archivedSessionsOf(project('p1'), 'general').map((s) => s.sessionId)).toEqual(['g']);
    expect(h.archivedSessionsOf(project('p1'), 't1').map((s) => s.sessionId)).toEqual(['x']);
    expect(h.archivedSessionsOf(project('p1'), 't2')).toEqual([]);
    expect(h.archivedSessionsOf(project('p1'), 'gone')).toEqual([]);
    const bare = make(makeEnv({ cachedProjectTreeAll: undefined }));
    const mine = unchecked<PProject>({ ...project('p9'), sessions: undefined, tracks: undefined });
    expect(bare.archivedSessionsOf(mine)).toEqual([]);
    expect(bare.archivedSessionsOf(mine, 'general')).toEqual([]);
    expect(bare.archivedSessionsOf(mine, 't1')).toEqual([]);
  });

  test('projectSessionsAll lists the sessions of a project and of its tracks, even for a project that has none of one', () => {
    const h = make(makeEnv());
    const loose = unchecked<PProject>({
      id: 'p',
      sessions: undefined,
      tracks: [
        { id: 't', sessions: undefined },
        { id: 'u', sessions: [session('a')] },
      ],
    });
    expect(h.projectSessionsAll(loose).map((s) => s.sessionId)).toEqual(['a']);
    expect(h.projectSessionsAll(unchecked<PProject>({ id: 'q', sessions: [session('b')], tracks: undefined })).map((s) => s.sessionId)).toEqual(['b']);
  });

  test('a page without the full tree has no label or folder for a path, and no project for a session', () => {
    const h = make(makeEnv({ cachedProjectTreeAll: undefined }));
    expect(h.projectRootLabel('/demo/p1')).toBeNull();
    expect(h.projectFolderMode('/demo/p1')).toBeNull();
    expect(h.projectForSession(session('s', { projectPath: '/demo/p1' }))).toBeNull();
    const tree = make(makeEnv({ cachedProjectTreeAll: { projects: [project('p1', { folders: undefined })] } }));
    expect(tree.projectFolderMode('/elsewhere')).toBeNull();
  });

  test('a session just launched joins a project that has no tracks list, and a tree that has no projects', () => {
    const noTracks = unchecked<PProject>({ ...project('p1'), tracks: undefined });
    const env = makeEnv({ cachedProjectTree: { projects: [noTracks] }, cachedProjectTreeAll: undefined });
    const h = make(env);
    const fresh = session('s1', { projectId: 'p1', trackId: 't9' });
    h.injectPendingIntoTree(fresh);
    expect(noTracks.sessions).toEqual([fresh]);
    h.injectPendingIntoTree(fresh);
    expect(noTracks.sessions).toHaveLength(1);
    h.injectPendingIntoTree(null);
    h.injectPendingIntoTree(session('s2'));
    expect(noTracks.sessions).toHaveLength(1);
  });

  test('the paths and tasks of a project with no folders list, and of a folder with no tasks list', () => {
    const entries = new Map([
      ['/demo/p1', { tasks: undefined, hasTaskFile: true, error: 'broken' }],
      ['/demo/p2', { tasks: [{ name: 'build', run: { running: true } }] }],
    ]);
    const h = make(makeEnv({ tasksByPath: entries }));
    const bare = unchecked<PProject>({ ...project('p1'), folders: undefined });
    expect(h.taskPseudoProject(bare)).toMatchObject({ projectPaths: ['/demo/p1'], tasks: [], taskError: 'p1: broken', hasTaskFile: true });
    expect(h.treeTaskPaths({ projects: [bare] })).toEqual(['/demo/p1']);
    expect(h.runningTasksFor(project('p2'))).toBe(1);
  });
});

describe('session rows', () => {
  function build(hoverPreview: boolean): HTMLElement {
    mocks.views.sessionRowModel = vi.fn(() => ({ className: 'pane-session' }));
    mocks.views.SessionRowParts = () => null;
    mocks.views.sessionRowHandlers = vi.fn(() => ({}));
    const env = makeEnv();
    return make(env).buildSessionRow(project('p1'), session('s1'), { hoverPreview });
  }

  test('a row selects its session, and its menu opens under the pointer, with the hover preview put away first when it has one', () => {
    for (const hoverPreview of [true, false]) {
      hover.hideSessionHoverPreview.mockClear();
      const row = build(hoverPreview);
      expect(row.dataset.sessionId).toBe('s1');
      row.click();
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 4, clientY: 5 });
      row.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(hover.hideSessionHoverPreview).toHaveBeenCalledTimes(hoverPreview ? 2 : 0);
      expect(hover.attachSessionHoverPreview).toHaveBeenCalledTimes(hoverPreview ? 1 : 0);
      hover.attachSessionHoverPreview.mockClear();
    }
  });

  test('sessionRowViewsOf is the components of the helpers that were made', () => {
    const h = make(makeEnv());
    mocks.views.marker = 'views';
    expect(sessionRowViewsOf(h)).toBe(mocks.views);
  });
});

describe('updateProjectStatusDots', () => {
  function page(html: string): void {
    document.body.replaceChildren(...new DOMParser().parseFromString(html, 'text/html').body.childNodes);
  }

  test('leaves alone a row or a card with no dot, a row React draws, a card of a track the project lacks, and a row of no session', () => {
    const p1 = project('p1', { sessions: [session('s1')], tracks: [{ id: 't1', sessions: undefined }] });
    const env = makeEnv({ cachedProjectTree: { projects: [p1] }, cachedProjectTreeAll: undefined });
    const h = make(env);
    page(`<div class="proj-row" data-project-id="p1"></div><div class="proj-row" data-project-id="p1" id="owned"><i class="proj-dot"></i></div>
      <div class="proj-row" data-project-id="gone"></div>
      <div class="tcard" data-track-key="t1" data-project-id="p1"></div><div class="tcard" data-track-key="general" data-project-id="p1"><div class="tcard-h"><i class="proj-dot"></i></div></div>
      <div class="tcard" data-track-key="x" data-project-id="gone"></div>
      <div class="pane-session" data-session-id="unknown"><i class="session-status-dot"></i></div>
      <div class="pane-session" id="react" data-session-id="s1"><i class="session-status-dot"></i></div>`);
    mocks.isReactOwned.mockImplementation((el: Element) => el.id === 'owned' || el.id === 'react');
    h.updateProjectStatusDots();
    expect(env.syncProjectSide).toHaveBeenCalledTimes(2);
    expect(env.applyProjectSubline).toHaveBeenCalledTimes(2);
    expect(env.refreshProjectDrawers).toHaveBeenCalledTimes(1);
    expect(mocks.bumpSessionRowStatus).toHaveBeenCalledTimes(1);
    expect(first(document.body, '#react .session-status-dot').classList.contains('running')).toBe(false);
  });

  test('renders the list again when the snoozed projects changed, and wakes the sessions bar when the page has one', () => {
    const refreshSessionsBar = vi.fn();
    const env = makeEnv({ cachedProjectTree: undefined, cachedProjectTreeAll: undefined, projectSnoozedKey: () => 'changed', refreshSessionsBar });
    make(env).updateProjectStatusDots();
    expect(env.renderProjectList).toHaveBeenCalledTimes(1);
    expect(refreshSessionsBar).toHaveBeenCalledTimes(1);
  });
});
