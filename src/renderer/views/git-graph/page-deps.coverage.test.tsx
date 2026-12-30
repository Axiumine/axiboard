// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's page-deps.ts: every entry hands what it is given to the one function it stands for, looked up when it
// is called, and a value entry gives the object itself. The modules it reaches are replaced by mocks that count their calls.
// Run: npx vitest run src/renderer/views/git-graph/page-deps.coverage.test.tsx
import { beforeEach, expect, test, vi, type MockInstance } from 'vitest';

const helpers = vi.hoisted(() => ({
  selectedProject: vi.fn(() => ({ id: 'p' })),
  projectTab: vi.fn(() => 'git'),
  setProjectTab: vi.fn(),
}));

vi.mock('../../../../shared/src/git-graph-layout');
vi.mock('../../ui/context-menu');
vi.mock('../../ui/icons');
vi.mock('../../ui/utils');
vi.mock('../dialogs/session-launch');
vi.mock('../git-changes/commit-dialog');
vi.mock('../git-workspace/workspace');
vi.mock('../knowledge/links');
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => helpers }));
vi.mock('../projects/helpers');
vi.mock('../project-page/overview-page');
vi.mock('../sidebar/reveal', () => ({ withReveal: (_name: string, fn: (...args: unknown[]) => unknown) => fn }));
vi.mock('../worktrees/repo-tabs');
vi.mock('./compare/compare');
vi.mock('./data');
vi.mock('./details');
vi.mock('./find');
vi.mock('./menu-ctx');
vi.mock('./paint');
vi.mock('./dialogs/dialogs');
vi.mock('./menus/menus');
vi.mock('./render');
vi.mock('./settings/settings');
vi.mock('./state');

import * as layout from '../../../../shared/src/git-graph-layout';
import * as contextMenu from '../../ui/context-menu';
import * as icons from '../../ui/icons';
import * as utils from '../../ui/utils';
import * as sessionLaunch from '../dialogs/session-launch';
import * as commitDialog from '../git-changes/commit-dialog';
import * as workspace from '../git-workspace/workspace';
import * as links from '../knowledge/links';
import * as projectHelpers from '../projects/helpers';
import * as overview from '../project-page/overview-page';
import * as repoTabs from '../worktrees/repo-tabs';
import * as Compare from './compare/compare';
import * as Data from './data';
import * as Details from './details';
import * as Find from './find';
import * as MenuCtx from './menu-ctx';
import * as Paint from './paint';
import * as Dialogs from './dialogs/dialogs';
import * as Menus from './menus/menus';
import * as Render from './render';
import * as Settings from './settings/settings';
import * as State from './state';
import { pageDeps } from './page-deps';
import { wireGitGraph } from '../../app/wire/git-graph';
import { callLoosely } from '../../../../testing/git-graph/kit';
import { fieldsIn } from '../../../common/unknown-values';

const namespaces: Record<string, object> = {
  layout,
  contextMenu,
  utils,
  sessionLaunch,
  commitDialog,
  workspace,
  links,
  projectHelpers,
  overview,
  repoTabs,
  Compare,
  Data,
  Details,
  Find,
  MenuCtx,
  Paint,
  Dialogs,
  Menus,
  Render,
  Settings,
  State,
};

/** Every mocked function of the modules page-deps reaches, by the module and the name it was exported under. */
function mocked(): Map<MockInstance<(...args: unknown[]) => unknown>, string> {
  const found = new Map<MockInstance<(...args: unknown[]) => unknown>, string>();
  for (const [space, ns] of Object.entries(namespaces)) {
    for (const [key, value] of Object.entries(fieldsIn(ns))) if (vi.isMockFunction(value)) found.set(value, `${space}.${key}`);
  }
  return found;
}

const targets = mocked();
const callsOf = (): string[] => [...targets].filter(([fn]) => fn.mock.calls.length > 0).map(([, name]) => name);

beforeEach(() => {
  vi.clearAllMocks();
});

const VALUES = new Set(['PICONS', 'computeGitGraphLayout']);
// The entries that are not named after what they call.
const RENAMED: Record<string, string> = {
  escapeHtml: 'utils.escapeHtml',
  escapeAttr: 'utils.escapeAttr',
  pathBasename: 'projectHelpers.pathBasename',
  showContextMenu: 'contextMenu.showContextMenu',
  closeContextMenu: 'contextMenu.closeContextMenu',
  openContextMenu: 'contextMenu.openContextMenu',
  launchTerminalSession: 'sessionLaunch.launchTerminalSession',
  openCommitDialog: 'commitDialog.openCommitDialog',
  knGitMenuItems: 'links.knGitMenuItems',
  renderOverview: 'overview.renderOverview',
  projectGitView: 'workspace.projectGitView',
  setProjectGitView: 'workspace.setProjectGitView',
  buildGitChangeTree: 'workspace.buildGitChangeTree',
  gitTreeRows: 'workspace.gitTreeRows',
};

test('before the wiring, an entry of a module that imports the seam says it is not wired', () => {
  expect(() => callLoosely(pageDeps.gitGraphPaint)).toThrow(ReferenceError);
  wireGitGraph();
});

test('every function entry calls the one function it stands for, and only that one', () => {
  const functions = Object.entries(pageDeps).filter(([name]) => !VALUES.has(name) && !['selectedProject', 'projectTab', 'setProjectTab'].includes(name));
  expect(functions.length).toBeGreaterThan(70);
  for (const [name, entry] of functions) {
    vi.clearAllMocks();
    callLoosely(entry, { id: 'p' }, 'x');
    const called = callsOf();
    expect(called, name).toHaveLength(1);
    const expected = RENAMED[name] ?? called[0];
    expect(called[0], name).toBe(expected);
    expect(called[0]?.endsWith(`.${name}`), name).toBe(true);
  }
});

test('the arguments reach the function as they were given, and what it answers is answered back', () => {
  const loaded = Promise.resolve();
  vi.mocked(Data.gitGraphLoadGraph).mockReturnValue(loaded);
  const args = [{ id: 'p' }, { state: 1 }, document.body, { reset: true }] as const;
  expect(pageDeps.gitGraphLoadGraph(...args)).toBe(loaded);
  expect(Data.gitGraphLoadGraph).toHaveBeenCalledWith(...args);
});

test('the project page entries ask the project helpers, and the launch of a session is made through its reveal', () => {
  expect(pageDeps.selectedProject()).toEqual({ id: 'p' });
  expect(pageDeps.projectTab({ id: 'p' })).toBe('git');
  expect(helpers.projectTab).toHaveBeenCalledWith({ id: 'p' });
  pageDeps.setProjectTab({ id: 'p' }, 'files');
  expect(helpers.setProjectTab).toHaveBeenCalledWith({ id: 'p' }, 'files');
  pageDeps.launchTerminalSession({ projectPath: '/r', projectId: 'p' });
  expect(sessionLaunch.launchTerminalSession).toHaveBeenCalledWith({ projectPath: '/r', projectId: 'p' });
});

test('the value entries give the object itself, not a call', () => {
  expect(pageDeps.PICONS()).toBe(icons.PICONS);
  expect(pageDeps.computeGitGraphLayout()).toBe(layout.computeGitGraphLayout);
});
