// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page around the actions of the Overview's widgets, for the tests that run them: the project on screen, its tabs, the
// other views and the main process, as spies. Importing this file mocks them for the test file that imports it first; the
// actions, what the user asked other views for (the `wanted` modules) and the sources read again are real.
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import type { SourceName } from '../shared/src/overview/sources';
import type { Action } from '../shared/src/overview/types';
import type { PProject } from '../src/renderer/views/projects/types';
import { callsOf } from './must';
import { need } from './need-value';
import { partly, unchecked } from './stand-in';
import { deferred } from './test-dom';

const spies = await vi.hoisted(async () => {
  const { spyBag } = await import('./spy-bag');
  return {
    /** The page's functions, whatever module they are of. */
    page: spyBag(
      'showProjectTab',
      'switchProjectWindowTab',
      'showNewSessionMenu',
      'showTaskPopover',
      'taskPseudoProject',
      'openProjectNote',
      'promptNewTrack',
      'showProjectScheduleMenu',
      'projectTabSession',
      'projectHasOpenSessions',
      'loadProjectPlan',
      'showStartItemMenu',
      'todoPrompt',
      'phasePrompt',
      'selectFilesFolder',
      'selectProjectFile',
      'turnToPage',
      'openConversation',
      'openStartedSession',
      'wantSignal',
      'setProjectGitView',
      'projectGitView',
      'shownGitRepo',
      'reload',
      'merged',
      'openNewPullRequest',
      'prApi',
      'openCommitDialog',
      'gitCommitToast',
      'showScheduleDialog',
      'loadSchedules',
      'openTaskManager',
      'showStatsPage',
      'applyTaskRun',
      'showTaskLog',
      'selectProject',
      'openFileInProjectEditor',
      'addTab',
      'fillTab',
      'knShowSymbol',
      'openInApp',
      'restartSession',
      'openAgentSetup',
      'showProjectCards',
      'setOverviewPrefs',
      'showContextMenu',
      'chosenRemote',
      'filesState',
    ),
    /** What the user has in front, and what the page knows. */
    at: {
      window: null as { projectId: string; tab: string } | null,
      selected: null as PProject | null,
      tab: 'overview',
      isWorking: false,
      projects: [] as PProject[],
      processViewer: true,
      openIds: new Set<string>(),
      knownIds: new Set<string>(),
      collapsed: ['later', 'mine'] as string[],
      worktrees: null as { mainPath: string }[] | null,
      isTabLoaded: false,
    },
  };
});
export const { page, at } = spies;

/** The states the views keep, to be dropped before each test. */
const states: { clear: () => void }[] = [];

/** What a view keeps of each project: `make` gives it the first time. */
function perProject<T>(make: () => T): (id: string) => T {
  const kept = new Map<string, T>();
  states.push(kept);
  return (id) => {
    const state = kept.get(id) ?? make();
    kept.set(id, state);
    return state;
  };
}

export const graphOf = perProject((): Record<string, unknown> => ({ selectedRepo: '/work/shown', pendingFocusHash: null }));
export const gitOf = perProject(() => ({ selectedFiles: new Map<string, string>(), selectionHint: new Map<string, unknown>() }));
export const pullsOf = perProject((): Record<string, unknown> => ({ notice: { text: 'of another one' } }));
const knowledgeStates = perProject((): Record<string, unknown> => ({ view: 'search', folder: null }));
export const knowledgeOf = ({ id }: { id: string }): Record<string, unknown> => knowledgeStates(id);

vi.mock('../src/renderer/views/project-page/shell-page', () => ({
  call: Object.assign(page, {
    selectedProject: () => at.selected,
    projectTab: () => at.tab,
    findTreeProject: (id: string | null | undefined) => at.projects.find((project) => project.id === id) ?? null,
  }),
  maybe: { projectHasOpenSessions: page.projectHasOpenSessions },
}));
vi.mock('../src/renderer/views/project-page/shell-calls', () => ({ own: page }));
vi.mock('../src/renderer/views/project-page/tabs-calls', () => ({ own: page }));
vi.mock('../src/renderer/views/project-page/tabs-page', () => ({ lexical: {}, more: page }));
vi.mock('../src/renderer/views/project-page/project-window', () => ({ projectWindow: () => at.window }));
vi.mock('../src/renderer/views/projects/helpers-island', () => ({ projectsUi: () => ({ working: at.isWorking }) }));
vi.mock('../src/renderer/views/project-page/project-files', () => ({
  selectFilesFolder: page.selectFilesFolder,
  selectProjectFile: page.selectProjectFile,
  rememberPlanFiles: vi.fn(),
}));
vi.mock('../src/renderer/views/project-page/plan-model', async (original) => ({ ...(await original<object>()), loadProjectPlan: page.loadProjectPlan }));
vi.mock('../src/renderer/views/actions/tab/mount', () => ({ turnToPage: page.turnToPage }));
vi.mock('../src/renderer/views/activity/open-session', () => ({ openConversation: page.openConversation, openStartedSession: page.openStartedSession }));
vi.mock('../src/renderer/views/activity/wanted-signal', () => ({ wantSignal: page.wantSignal }));
vi.mock('../src/renderer/views/git-graph/state', () => ({ gitGraphState: graphOf }));
vi.mock('../src/renderer/views/git-workspace/workspace', () => ({ gitTabState: gitOf, projectGitView: page.projectGitView, setProjectGitView: page.setProjectGitView, shownGitRepo: page.shownGitRepo }));
vi.mock('../src/renderer/views/git-workspace/chosen-remotes', () => ({ chosenRemote: page.chosenRemote, chooseRemote: vi.fn(), prRemotesKey: vi.fn() }));
vi.mock('../src/renderer/views/worktrees/worktrees-actions', () => ({ wtTabState: () => ({ repositories: at.worktrees }) }));
vi.mock('../src/renderer/views/worktrees/worktrees-tab', () => ({ wtActions: () => ({ reload: page.reload }), wtActionDialogs: () => ({ merged: page.merged }) }));
vi.mock('../src/renderer/views/pull-requests/tab', () => ({ prTabState: pullsOf }));
vi.mock('../src/renderer/views/pull-requests/new-pr-dialog', () => ({ openNewPullRequest: page.openNewPullRequest }));
vi.mock('../src/renderer/views/pull-requests/pr-api', () => ({ prApi: page.prApi }));
vi.mock('../src/renderer/views/git-changes/commit-dialog', () => ({ openCommitDialog: page.openCommitDialog, gitCommitToast: page.gitCommitToast }));
vi.mock('../src/renderer/views/schedules/ScheduleDialog', () => ({ showScheduleDialog: page.showScheduleDialog }));
vi.mock('../src/renderer/views/schedules/schedules-model', () => ({ loadSchedules: page.loadSchedules }));
vi.mock('../src/renderer/views/task-manager/island', () => ({ processViewerMain: () => (at.processViewer ? { open: page.openTaskManager } : null) }));
vi.mock('../src/renderer/app/shell/tabs', () => ({ showStatsPage: page.showStatsPage }));
vi.mock('../src/renderer/views/task-runner/task-runner', () => ({ applyTaskRun: page.applyTaskRun, showTaskLog: page.showTaskLog }));
vi.mock('../src/renderer/views/projects/drawers-render', () => ({ selectProject: page.selectProject }));
vi.mock('../src/renderer/views/project-files/files-tab', () => ({
  openFileInProjectEditor: page.openFileInProjectEditor,
  ensureProjectEditor: () => ({
    tabs: {
      add: (...args: unknown[]) => {
        page.addTab(...args);
        return { loaded: at.isTabLoaded };
      },
      fill: page.fillTab,
    },
  }),
}));
vi.mock('../src/renderer/views/knowledge/state', () => ({ knShowSymbol: page.knShowSymbol, knState: knowledgeOf }));
vi.mock('../src/renderer/app/shell/open-in-app', () => ({ openInApp: page.openInApp }));
vi.mock('../src/renderer/app/shell/state', () => ({ sessionMap: () => at.knownIds, openSessions: at.openIds }));
vi.mock('../src/renderer/app/shell/restart-session', () => ({ restartSession: page.restartSession }));
vi.mock('../src/renderer/views/agent-setup/open-changes', () => ({ openAgentSetup: page.openAgentSetup }));
vi.mock('../src/renderer/views/sessions-tab/sessions-tab', () => ({ showProjectCards: page.showProjectCards }));
vi.mock('../src/renderer/views/overview/overview', () => ({ ensureOverviewPrefs: () => ({ group: { collapsed: at.collapsed } }), setOverviewPrefs: page.setOverviewPrefs }));
vi.mock('../src/renderer/ui/context-menu', () => ({ showContextMenu: page.showContextMenu }));

const { runAction } = await import('../src/renderer/views/overview/actions');
const { dropEdit, openEdit } = await import('../src/renderer/views/overview/edit/open-edits');

export const PROJECT = partly<PProject>({ id: 'p1', name: 'Shop', root: '/work/shop', folders: [{ path: '/work/shop-api' }], sessions: [] });
export const OTHER = partly<PProject>({ id: 'p2', name: 'Blog', root: '/work/blog', sessions: [] });
export const SOURCES: readonly SourceName[] = ['pulls'];

/** The main process: what a test gives it, over the answers of a call that went well. */
export const api: Record<string, Mock> = {};

/** The call `name` of the main process, which this page has. */
export const asked = (name: string): Mock => need(api[name], name);

/** What the user was told. */
export const alerts: Mock<(text: unknown) => void> = vi.fn();
export const confirms: Mock<(text?: string) => boolean> = vi.fn();
/** What the alerts said, in order. */
export const said = (): unknown[] => alerts.mock.calls.map(([text]) => text);

/** The user has the Overview of PROJECT in front, in the main window; `answers` are the main process's. */
export function openPage(answers: Record<string, unknown> = {}): void {
  vi.resetAllMocks();
  for (const name of Object.keys(api)) Reflect.deleteProperty(api, name);
  for (const kept of states) kept.clear();
  dropEdit('p1');
  Object.assign(at, { window: null, selected: PROJECT, tab: 'overview', isWorking: false, projects: [PROJECT, OTHER], processViewer: true, worktrees: null, isTabLoaded: false });
  at.openIds.clear();
  at.knownIds.clear();
  const viewer = document.createElement('div');
  viewer.id = 'project-viewer';
  document.body.replaceChildren(viewer, document.createElement('button'));
  const all: Record<string, unknown> = { readOverviewSource: { state: 'ready', value: {}, readAt: 0 }, askTabWindow: false, runInMainWindow: true, getProjectForges: null, ...answers };
  for (const [name, answer] of Object.entries(all)) api[name] = vi.fn(() => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)));
  window.api = partly<typeof window.api>(api);
  confirms.mockReturnValue(true);
  page.showProjectTab.mockImplementation((_project: unknown, tab: string) => {
    at.tab = tab;
  });
  page.switchProjectWindowTab.mockImplementation((_project: unknown, tab: string) => {
    at.window = at.window && { ...at.window, tab };
    return Promise.resolve();
  });
  page.projectGitView.mockReturnValue('worktrees');
  page.reload.mockResolvedValue(undefined);
  Object.assign(window, { alert: alerts, confirm: confirms });
}

export const button = (): HTMLElement => need(document.querySelector('button'), 'button');

/** Presses a widget's button that does `action`; whether it was done. */
export const press = (action: Action, { confirm, project = PROJECT }: { confirm?: string; project?: PProject } = {}): Promise<boolean> => runAction(project, action, { anchor: button(), confirm, sources: SOURCES });

/** The sources of PROJECT that were read again. */
export const readAgain = (): unknown[] => callsOf(asked('readOverviewSource')).map(([, name]) => name);

const EMPTY = { layout: { version: 1 as const, items: [] }, revision: 0 };

/** What was under way with the answers there are by now is over. */
export async function settled(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
}

/** The ways a user can be somewhere else by the time an answer comes. */
export const LEFT: Record<string, () => void> = {
  'another project': () => {
    at.selected = OTHER;
  },
  'another tab': () => {
    at.tab = 'plan';
  },
  'a session': () => {
    at.isWorking = true;
  },
  'a page of the app': () => {
    need(document.getElementById('project-viewer'), 'page').style.display = 'none';
  },
  'the editor of the Overview': () => {
    openEdit(PROJECT, { ...EMPTY, own: false, common: EMPTY });
  },
};

/** What opens something, or says something, to the user. */
const SEEN = ['showProjectTab', 'switchProjectWindowTab', 'showContextMenu', 'showStartItemMenu', 'openCommitDialog', 'openNewPullRequest', 'showScheduleDialog', 'knShowSymbol', 'merged', 'openFileInProjectEditor', 'openInApp', 'openConversation', 'selectProject'] as const;

/** What was opened, by the name of what opens it. */
export const seen = (): string[] => [...SEEN.filter((name) => callsOf(page[name]).length > 0), ...(alerts.mock.calls.length ? ['alert'] : [])];

/** The main process, or the module of the page that reads it, answers `name` when the test says so. */
export function later(name: string): { answer: (value: unknown) => void; fail: (error: Error) => void } {
  const { promise, resolve } = deferred<unknown>();
  if (name in page) need(unchecked<Record<string, Mock>>(page)[name], name).mockReturnValue(promise);
  else api[name] = vi.fn(() => promise);
  return {
    answer: resolve,
    fail: (error) => {
      resolve(Promise.reject(error));
    },
  };
}
