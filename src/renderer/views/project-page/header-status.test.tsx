// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dot beside a project's name follows its sessions. A session whose CLI ends at once has a dot while it starts and none
// a moment later; the page draws again after that (a click on the session shows its messages under the header). The
// dot is React's: the helpers must leave its element to React, or the next draw fails (removeChild), the header is
// replaced by "This part of the window could not be drawn", and the messages of the session never load.
import { act, render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

/** The helpers the page calls, made in beforeEach. */
interface Helpers {
  stateDot(state: string, extra: string): string;
  groupState(sessions: unknown[]): string;
  projectSessionsAll(project: unknown): unknown[];
  findTreeProject(id: string): unknown;
  updateProjectStatusDots(): void;
}

const h = vi.hoisted(() => {
  const made: { current: Helpers | null } = { current: null };
  const live = (): Helpers => {
    if (!made.current) throw new Error('the helpers are made in beforeEach');
    return made.current;
  };
  const helpers: Helpers = {
    stateDot: (state, extra) => live().stateDot(state, extra),
    groupState: (sessions) => live().groupState(sessions),
    projectSessionsAll: (project) => live().projectSessionsAll(project),
    findTreeProject: (id) => live().findTreeProject(id),
    updateProjectStatusDots: () => {
      live().updateProjectStatusDots();
    },
  };
  return {
    helpers,
    made,
    call: {
      markHtml: () => '<span class="mark"></span>',
      projectStatusChip: () => '',
      stateDot: (state: string, extra: string) => helpers.stateDot(state, extra),
      groupState: (sessions: unknown[]) => helpers.groupState(sessions),
      projectSessionsAll: (project: unknown) => helpers.projectSessionsAll(project),
      findTreeProject: (id: string) => helpers.findTreeProject(id),
      taskPseudoProject: () => ({ projectPaths: [] }),
      scheduleButtonHtml: () => '',
      sessionTabState: () => '',
      projectTab: () => 'overview',
    },
  };
});

vi.mock('./shell-page', () => ({ call: h.call }));
vi.mock('./shell-calls', () => ({ own: {} }));
vi.mock('./project-window', () => ({ PROJECT_WINDOW_TAB_LABELS: {} }));
vi.mock('./folder-git', () => ({ FolderChip: () => null }));
vi.mock('../projects/list-render', () => ({
  batchListUpdates: (run: () => void) => {
    run();
  },
}));
vi.mock('../../app/mount', () => ({ mountIsland: vi.fn() }));
vi.mock('../../theme/paint', () => ({ currentPainter: () => ({ style: (style: object) => style }), INLINE_COLORED: '.never-matches' }));

import { createProjectHelpers } from '../projects/helpers';
import type { HelpersEnv } from '../projects/env';
import type { HoverPreview } from '../projects/hover-preview';
import type { SessionLaunches } from '../projects/session-launches';
import type { PProject, PSession, ProjectNavigation, ProjectsUi, TaskEntry } from '../projects/types';
import { ProjectHeader } from './ProjectHeader';
import type { ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const alpha: PProject = { id: 'p1', name: 'Alpha', root: '/demo/alpha', sessions: [{ sessionId: 's1' }], tracks: [] };
const tree: { projects: PProject[] } = { projects: [alpha] };
const running = new Set<string>();
const busy = new Map<string, boolean>();

function makeEnv(): HelpersEnv {
  return partly<HelpersEnv>({
    cachedProjectTree: tree,
    cachedProjectTreeAll: tree,
    showArchived: false,
    searchMatchIds: null,
    projectsUi: partly<ProjectsUi>({ navigationByProject: new Map<string, ProjectNavigation>(), selectedProjectId: 'p1', snoozedKey: 'none', archivedOpen: {} }),
    sessionMap: new Map<string, PSession>(),
    tasksByPath: new Map<string, TaskEntry>(),
    attentionSessions: new Set(),
    responseReadySessions: new Set(),
    sessionBusyState: busy,
    sessionSubagentState: undefined,
    isSessionRunning: (id: string) => running.has(id),
    sessionEventTime: () => 0,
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
  });
}

const hover = { hideSessionHoverPreview: vi.fn(), attachSessionHoverPreview: vi.fn() };
const project: ShellProject = alpha;
const stateNow = (of: ShellProject): string => h.helpers.groupState(h.helpers.projectSessionsAll(of));

/** The page's draw: renderOverview computes the state and gives it to the header. */
function header(of: ShellProject = project): ReactElement {
  return <ProjectHeader project={of} tabName="overview" tabSession={null} showSessionTab={false} running={0} state={stateNow(of)} tabsScroll={0} />;
}

let view: ReturnType<typeof render>;
const dots = (): string[] => [...view.container.querySelectorAll('.ws-title-status .proj-dot')].map((dot) => [...dot.classList].sort((a, b) => a.localeCompare(b)).join(' '));

beforeEach(() => {
  tree.projects = [alpha];
  running.clear();
  busy.clear();
  h.made.current = createProjectHelpers(makeEnv(), partly<SessionLaunches>({}), partly<HoverPreview>(hover));
  const viewer = document.createElement('div');
  viewer.id = 'project-viewer';
  document.body.replaceChildren(viewer);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  running.add('s1');
  busy.set('s1', true);
  view = render(header(), { container: viewer });
});

afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

describe("the project header's status dot when the sessions change under it", () => {
  test('a session that stops takes the dot away, and the next draw of the page goes through', () => {
    expect(dots()).toEqual(['proj-dot proj-dot--lg running']);
    running.clear();
    act(() => {
      h.helpers.updateProjectStatusDots();
    });
    expect(dots()).toEqual([]);
    expect(() => view.rerender(header())).not.toThrow();
    expect(dots()).toEqual([]);
  });

  test('a session that starts after a quiet draw shows one dot, and the next draw does not add a second', () => {
    running.clear();
    act(() => {
      h.helpers.updateProjectStatusDots();
    });
    view.rerender(header());
    expect(dots()).toEqual([]);
    running.add('s1');
    act(() => {
      h.helpers.updateProjectStatusDots();
    });
    expect(dots()).toEqual(['proj-dot proj-dot--lg running']);
    view.rerender(header());
    expect(dots()).toEqual(['proj-dot proj-dot--lg running']);
  });

  test('a state that changes from one to another is the same dot, with the new state', () => {
    busy.set('s1', false);
    act(() => {
      h.helpers.updateProjectStatusDots();
    });
    expect(dots()).toEqual(['idle proj-dot proj-dot--lg']);
    view.rerender(header());
    expect(dots()).toEqual(['idle proj-dot proj-dot--lg']);
  });

  test('a session that arrives with a new load of the tree, while the header stays, shows its dot', () => {
    running.clear();
    const drawnFrom: PProject = { ...alpha, sessions: [] };
    view.rerender(header(drawnFrom));
    expect(dots()).toEqual([]);
    tree.projects = [{ ...alpha, sessions: [{ sessionId: 's1' }, { sessionId: 's2' }] }];
    running.add('s2');
    busy.set('s2', true);
    act(() => {
      h.helpers.updateProjectStatusDots();
    });
    expect(dots()).toEqual(['proj-dot proj-dot--lg running']);
    expect(() => view.rerender(header(drawnFrom))).not.toThrow();
    expect(dots()).toEqual(['proj-dot proj-dot--lg running']);
  });

  test("a project that is not in the tree (a task's) follows its own sessions", () => {
    running.clear();
    const task: PProject = { id: 'task:t1', name: 'Task', root: '/demo/task', sessions: [], tracks: [] };
    view.rerender(header(task));
    expect(dots()).toEqual([]);
    task.sessions = [{ sessionId: 's3' }];
    running.add('s3');
    busy.set('s3', true);
    act(() => {
      h.helpers.updateProjectStatusDots();
    });
    expect(dots()).toEqual(['proj-dot proj-dot--lg running']);
  });

  test('the page drawn again with no change in between keeps the dot it was given', () => {
    running.clear();
    view.rerender(header());
    expect(dots()).toEqual([]);
  });
});
