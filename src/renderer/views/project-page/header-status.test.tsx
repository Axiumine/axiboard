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
  updateProjectStatusDots(): void;
}

const h = vi.hoisted(() => {
  const helpers = {} as Helpers;
  return {
    helpers,
    call: {
      markHtml: () => '<span class="mark"></span>',
      projectStatusChip: () => '',
      stateDot: (state: string, extra: string) => helpers.stateDot(state, extra),
      groupState: (sessions: unknown[]) => helpers.groupState(sessions),
      projectSessionsAll: (project: unknown) => helpers.projectSessionsAll(project),
      taskPseudoProject: () => ({ projectPaths: [] }),
      scheduleButtonHtml: () => '',
      sessionTabState: () => '',
    },
  };
});

vi.mock('./shell-page', () => ({ call: h.call }));
vi.mock('./shell-calls', () => ({ own: {} }));
vi.mock('./project-window', () => ({ PROJECT_WINDOW_TAB_LABELS: {} }));
vi.mock('./folder-git', () => ({ FolderChip: () => null }));
vi.mock('../projects/list-render', () => ({ batchListUpdates: (run: () => void) => { run(); } }));
vi.mock('../../app/mount', () => ({ mountIsland: vi.fn() }));
vi.mock('../../theme/paint', () => ({ currentPainter: () => ({ style: (style: object) => style }), INLINE_COLORED: '.never-matches' }));

import { createProjectHelpers } from '../projects/helpers';
import type { HelpersEnv } from '../projects/env';
import type { PProject } from '../projects/types';
import { ProjectHeader } from './ProjectHeader';
import type { ShellProject } from './shell-state';

const alpha: PProject = { id: 'p1', name: 'Alpha', root: '/demo/alpha', sessions: [{ sessionId: 's1' }], tracks: [] };
const running = new Set<string>();
const busy = new Map<string, boolean>();

function makeEnv(): HelpersEnv {
  return {
    cachedProjectTree: { projects: [alpha] }, cachedProjectTreeAll: { projects: [alpha] }, showArchived: false, searchMatchIds: null,
    projectsUi: { navigationByProject: new Map(), selectedProjectId: 'p1', snoozedKey: 'none', archivedOpen: {} },
    sessionMap: new Map(), tasksByPath: new Map(), attentionSessions: new Set(), responseReadySessions: new Set(), sessionBusyState: busy,
    sessionSubagentState: undefined, isSessionRunning: (id: string) => running.has(id), sessionEventTime: () => 0,
    selectSession: vi.fn(), showContextMenu: vi.fn(), sessionMenuItems: vi.fn(() => []), refreshProjectDrawers: vi.fn(),
    projectSnoozedKey: () => 'none', renderProjectList: vi.fn(), syncProjectSide: vi.fn(), applyProjectSubline: vi.fn(), refreshSessionsBar: undefined, projectWokeAt: () => null,
  } as unknown as HelpersEnv;
}

const hover = { hideSessionHoverPreview: vi.fn(), attachSessionHoverPreview: vi.fn() };
const project: ShellProject = alpha;
const stateNow = (): string => h.helpers.groupState(h.helpers.projectSessionsAll(alpha));

/** The page's draw: renderOverview computes the state and gives it to the header. */
function header(): ReactElement {
  return <ProjectHeader project={project} tabName="overview" tabSession={null} showSessionTab={false} running={0} state={stateNow()} tabsScroll={0} />;
}

let view: ReturnType<typeof render>;
const dots = (): string[] => [...view.container.querySelectorAll('.ws-title-status .proj-dot')].map(dot => [...dot.classList].sort((a, b) => a.localeCompare(b)).join(' '));

beforeEach(() => {
  running.clear();
  busy.clear();
  Object.assign(h.helpers, createProjectHelpers(makeEnv(), {} as never, hover as never));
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

describe('the project header\'s status dot when the sessions change under it', () => {
  test('a session that stops takes the dot away, and the next draw of the page goes through', () => {
    expect(dots()).toEqual(['proj-dot proj-dot--lg running']);
    running.clear();
    act(() => { h.helpers.updateProjectStatusDots(); });
    expect(dots()).toEqual([]);
    expect(() => view.rerender(header())).not.toThrow();
    expect(dots()).toEqual([]);
  });

  test('a session that starts after a quiet draw shows one dot, and the next draw does not add a second', () => {
    running.clear();
    act(() => { h.helpers.updateProjectStatusDots(); });
    view.rerender(header());
    expect(dots()).toEqual([]);
    running.add('s1');
    act(() => { h.helpers.updateProjectStatusDots(); });
    expect(dots()).toEqual(['proj-dot proj-dot--lg running']);
    view.rerender(header());
    expect(dots()).toEqual(['proj-dot proj-dot--lg running']);
  });

  test('a state that changes from one to another is the same dot, with the new state', () => {
    busy.set('s1', false);
    act(() => { h.helpers.updateProjectStatusDots(); });
    expect(dots()).toEqual(['idle proj-dot proj-dot--lg']);
    view.rerender(header());
    expect(dots()).toEqual(['idle proj-dot proj-dot--lg']);
  });

  test('the page drawn again with no change in between keeps the dot it was given', () => {
    running.clear();
    view.rerender(header());
    expect(dots()).toEqual([]);
  });
});
