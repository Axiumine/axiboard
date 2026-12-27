// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the widgets that open something: what each of them opens, of the right project, and what they say when it
// is not there any more. Where the user is by then is in action-places.test.tsx.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { alerts, api, asked, at, button, gitOf, graphOf, OTHER, openPage, page, press, PROJECT, pullsOf, readAgain, settled, SOURCES } from '../../../../testing/overview-actions-world';
import { callArg, callsOf } from '../../../../testing/must';
import { need } from '../../../../testing/need-value';
import { unchecked } from '../../../../testing/stand-in';
import type { Action } from '../../../../shared/src/overview/types';
import { hgProjectId } from '../../../../shared/src/vcs-id';
import { wantedRuns } from '../actions/tab/wanted-run';
import { wantedAsk, wantedJob } from '../factory/pending-job';
import { newMrs, wantedMrs } from '../gitlab/mrs/wanted-mr';
import { wantedPipelines } from '../gitlab/pipelines/wanted-pipeline';
import { wantedGitlabIssues, wantedIssues } from '../issues/wanted-issue';
import { planState } from '../project-page/plan-model';
import { refreshVcs, resetVcs } from '../project-page/vcs-presence';
import { takeWantedPhase } from '../project-page/wanted-phase';
import { showWantedPr } from '../pull-requests/wanted-pr';

const REPO = '/work/shop';

beforeEach(() => {
  openPage();
  resetVcs();
});

/** One of the menu's lines, by what it says. */
interface Line { label: string; disabled?: boolean; onClick?: () => unknown }
const menu = (): Line[] => unchecked<Line[]>(callArg(page.showContextMenu, 0, 0));
const pick = async (label: string): Promise<void> => {
  menu().find(line => line.label === label)?.onClick?.();
  await settled();
};

const said = (): unknown[] => alerts.mock.calls.map(([text]) => text);

describe('a tab', () => {
  test('opens, and Files on the folder that is named', async () => {
    expect(await press({ op: 'open-tab', tab: 'todos' })).toBe(true);
    expect(page.showProjectTab).toHaveBeenLastCalledWith(PROJECT, 'todos');
    expect(page.selectFilesFolder).not.toHaveBeenCalled();
    await press({ op: 'open-tab', tab: 'files', repoPath: '/work/shop-api' });
    expect(page.selectFilesFolder).toHaveBeenCalledExactlyOnceWith(PROJECT, '/work/shop-api');
    await press({ op: 'open-tab', tab: 'todos', repoPath: '/work/shop-api' });
    expect(page.selectFilesFolder).toHaveBeenCalledOnce();
    // Nobody else had to be asked.
    expect(api['askTabWindow']).not.toHaveBeenCalled();
  });

  test('of the repositories opens on a view, Mercurial on a project of its own', async () => {
    await press({ op: 'open-tab', tab: 'git', view: 'pulls', repoPath: REPO });
    expect(page.setProjectGitView).toHaveBeenLastCalledWith('p1', 'pulls', REPO);
    await press({ op: 'open-tab', tab: 'hg', view: 'history' });
    expect(page.setProjectGitView).toHaveBeenLastCalledWith(hgProjectId('p1'), 'history', undefined);
    expect(page.showProjectTab).toHaveBeenLastCalledWith(PROJECT, 'hg');
  });

  test('of a service opens on a repository that is on it, where the one shown is not', async () => {
    const LOCAL = { path: '/work/notes', github: false, gitlab: false, otherHosts: [] };
    const ON_GITLAB = { path: '/work/shop-app', github: false, gitlab: true, otherHosts: [] };
    const ON_GITHUB = { path: REPO, github: true, gitlab: false, otherHosts: [] };
    const opened = async (view: string, repositories: unknown[], shown: string | null): Promise<unknown> => {
      openPage({ getProjectForges: { repositories } });
      page.shownGitRepo.mockReturnValue(shown);
      expect(await press({ op: 'open-tab', tab: 'git', view })).toBe(true);
      return callArg(page.setProjectGitView, 0, 2);
    };
    const all = [LOCAL, ON_GITLAB, ON_GITHUB];
    expect(await opened('pulls', all, LOCAL.path)).toBe(REPO);
    expect(await opened('gitlab-mrs', all, null)).toBe(ON_GITLAB.path);
    // The other service's own, where nothing is on this one.
    expect(await opened('actions', [LOCAL, ON_GITLAB], null)).toBe(ON_GITLAB.path);
    // The one the user left the tab on stays.
    expect(await opened('pulls', all, REPO)).toBeUndefined();
    expect(await opened('pulls', [LOCAL], LOCAL.path)).toBeUndefined();
    // The views of git itself ask nobody.
    expect(await opened('worktrees', all, LOCAL.path)).toBeUndefined();
    expect(api['getProjectForges']).not.toHaveBeenCalled();
  });

  test('of a service opens as it is when nobody can say which repositories are on it', async () => {
    openPage({ getProjectForges: new Error('It failed.') });
    expect(await press({ op: 'open-tab', tab: 'git', view: 'pulls' })).toBe(true);
    expect(page.setProjectGitView).toHaveBeenCalledExactlyOnceWith('p1', 'pulls', undefined);
    expect(said()).toEqual([]);
  });

  test('of a version control the project does not have says so', async () => {
    Object.assign(api, { getProjectVcs: vi.fn(() => Promise.resolve({ ok: true, git: false, hg: false })) });
    await refreshVcs(PROJECT);
    expect(await press({ op: 'open-tab', tab: 'git', view: 'pulls' })).toBe(false);
    expect(await press({ op: 'open-tab', tab: 'hg', view: 'history' })).toBe(false);
    expect(said()).toEqual(['No Git repository can be read in this project.', 'No Mercurial repository can be read in this project.']);
    expect(page.showProjectTab).not.toHaveBeenCalled();
  });

  test('of the plan opens on a phase, shown and unfolded, or says that it is gone', async () => {
    openPage({ getProjectPlan: { ok: true, plan: { phases: [{ id: 'f1' }] } } });
    expect(await press({ op: 'open-tab', tab: 'plan', view: 'f1' })).toBe(true);
    expect(planState(PROJECT).expanded.has('f1')).toBe(true);
    expect(takeWantedPhase('p1', 'f1')).toBe(true);
    expect(await press({ op: 'open-tab', tab: 'plan', view: 'f2' })).toBe(false);
    expect(said()).toEqual(['This phase is no longer in the plan.']);
    expect(readAgain()).toEqual(SOURCES);
    expect(page.showProjectTab).toHaveBeenCalledOnce();
  });

  test('of the sessions needs a session', async () => {
    expect(await press({ op: 'open-tab', tab: 'session' })).toBe(false);
    expect(said()).toEqual(['No session of this project is open.']);
    page.projectHasOpenSessions.mockReturnValue(true);
    expect(await press({ op: 'open-tab', tab: 'session' })).toBe(true);
    page.projectHasOpenSessions.mockReturnValue(false);
    page.projectTabSession.mockReturnValue({ sessionId: 's1' });
    expect(await press({ op: 'open-tab', tab: 'session' })).toBe(true);
    expect(page.showProjectTab).toHaveBeenCalledTimes(2);
  });

  test.each([
    [{ index: true, view: true }, true, []],
    [{ error: 'busy' }, true, []],
    [{ index: false, view: true }, false, ["Activity is off for this project: it is turned on in the project's settings."]],
    [{ index: true, view: false }, false, ["The Activity tab is hidden for this project: it is shown again in the project's settings."]],
  ])('of the activity with the settings %o: %s', async (getActivitySettings, isDone, words) => {
    openPage({ getActivitySettings });
    expect(await press({ op: 'open-tab', tab: 'activity' })).toBe(isDone);
    expect(await press({ op: 'open-signal', kind: 'failing-tool', subject: 'Bash' })).toBe(isDone);
    expect(said()).toEqual([...words, ...words]);
    if (isDone) expect(page.wantSignal).toHaveBeenCalledExactlyOnceWith('p1', { kind: 'failing-tool', subject: 'Bash' });
    else expect(page.wantSignal).not.toHaveBeenCalled();
  });

  test('is where something is turned on, and the settings for the activity', async () => {
    await press({ op: 'turn-on', what: 'queue' });
    expect(page.showProjectTab).toHaveBeenLastCalledWith(PROJECT, 'queue');
    const part = document.createElement('div');
    part.id = 'ws-set-activity';
    part.scrollIntoView = vi.fn();
    document.body.append(part);
    await press({ op: 'turn-on', what: 'activity' });
    expect(page.showProjectTab).toHaveBeenLastCalledWith(PROJECT, 'settings');
    expect(part.scrollIntoView).toHaveBeenCalledOnce();
    part.remove();
    expect(await press({ op: 'turn-on', what: 'activity' })).toBe(true);
  });

  test('is where one signs in, as the app has no login of its own', async () => {
    await press({ op: 'sign-in', service: 'gitlab' });
    expect(page.setProjectGitView).toHaveBeenLastCalledWith('p1', 'gitlab-mrs', undefined);
    await press({ op: 'sign-in', service: 'github' });
    expect(page.setProjectGitView).toHaveBeenLastCalledWith('p1', 'pulls', undefined);
  });
});

describe('something of a repository', () => {
  const GONE = expect.any(Function) as () => void;
  test.each<[Action, string, () => unknown, unknown]>([
    [{ op: 'open-merge-request', repoPath: REPO, iid: 88 }, 'gitlab-mrs', () => wantedMrs.of('p1', REPO), { iid: 88, onGone: GONE }],
    [{ op: 'open-merge-request', repoPath: REPO, iid: 88, isMerged: true }, 'gitlab-mrs', () => wantedMrs.of('p1', REPO), { iid: 88, onGone: null }],
    [{ op: 'open-issue', repoPath: REPO, number: 7 }, 'issues', () => wantedIssues.of('p1', REPO), { number: 7, onGone: GONE }],
    [{ op: 'open-issue', repoPath: REPO, number: 8, service: 'gitlab' }, 'gitlab-issues', () => wantedGitlabIssues.of('p1', REPO), { number: 8, onGone: GONE }],
    [{ op: 'open-run', repoPath: REPO, runId: 812 }, 'actions', () => wantedRuns.of('p1', REPO), { runId: 812, onGone: GONE }],
    [{ op: 'open-run', repoPath: REPO, runId: 9, service: 'gitlab' }, 'gitlab-pipelines', () => wantedPipelines.of('p1', REPO), { id: 9, onGone: GONE }],
    [{ op: 'new-pull-request', repoPath: REPO, service: 'gitlab' }, 'gitlab-mrs', () => newMrs.of('p1', REPO), true],
  ])('%o opens in its view', async (action, view, wanted, what) => {
    expect(await press(action)).toBe(true);
    expect(page.setProjectGitView).toHaveBeenCalledExactlyOnceWith('p1', view, REPO);
    expect(page.showProjectTab).toHaveBeenCalledExactlyOnceWith(PROJECT, 'git');
    expect(wanted()).toEqual(what);
  });

  test('that its view finds gone has its widget read again', async () => {
    await press({ op: 'open-issue', repoPath: REPO, number: 7 });
    expect(readAgain()).toEqual([]);
    need(wantedIssues.take('p1', REPO), 'issue').onGone();
    expect(readAgain()).toEqual(SOURCES);
  });

  test('a pull request opens in its view, or on GitHub when it is merged', async () => {
    await press({ op: 'open-pull-request', repoPath: REPO, number: 479 });
    // What the view said of another one is over.
    expect(pullsOf('p1')['notice']).toBeNull();
    const rows = { open: { items: [{ number: 479 }], truncated: false }, show: vi.fn(), say: vi.fn() };
    expect(showWantedPr('p1', REPO, true, rows)).toBe(true);
    expect(rows.show).toHaveBeenCalledExactlyOnceWith(479);
    Object.assign(api, { openExternal: vi.fn(() => Promise.resolve()) });
    await press({ op: 'open-pull-request', repoPath: REPO, number: 480, url: 'https://example.com/pull/480' });
    await press({ op: 'open-url', url: 'https://example.com/run' });
    expect(callsOf(asked('openExternal'))).toEqual([['https://example.com/pull/480'], ['https://example.com/run']]);
    expect(page.showProjectTab).toHaveBeenCalledOnce();
  });

  test('a run and the deployments turn the Actions view to their page', async () => {
    await press({ op: 'open-run', repoPath: REPO, runId: 812 });
    expect(page.turnToPage).toHaveBeenLastCalledWith(PROJECT, REPO, { kind: 'run', runId: 812, attempt: null, tab: 'summary' });
    await press({ op: 'open-deployments', repoPath: REPO });
    expect(page.turnToPage).toHaveBeenLastCalledWith(PROJECT, REPO, { kind: 'deployments' });
    expect(page.setProjectGitView).toHaveBeenLastCalledWith('p1', 'actions', REPO);
  });

  test('a commit opens in the History, which says when it is not there', async () => {
    await press({ op: 'open-commit', vcs: 'git', repoPath: REPO, hash: 'abc1234' });
    const history = graphOf('p1');
    expect(history).toMatchObject({ pendingFocusHash: 'abc1234', pendingFocusRepo: REPO, focusTries: 0 });
    const missed = unchecked<(hash: string) => void>(history['onFocusMissed']);
    // Another commit was asked for since.
    missed('fff0000');
    expect(said()).toEqual([]);
    missed('abc1234');
    expect(said()).toEqual([expect.stringContaining('This commit is not in the History as it is shown')]);
    expect(readAgain()).toEqual(SOURCES);
    await press({ op: 'open-commit', vcs: 'hg', repoPath: '/work/old', hash: '99' });
    expect(graphOf(hgProjectId('p1'))).toMatchObject({ pendingFocusHash: '99' });
  });

  test('its changes open on a file that is still changed', async () => {
    openPage({ getProjectGitDiff: { diff: '' } });
    const file = { path: 'src/cart.ts', oldPath: null, code: ' M', kind: 'modified' as const, side: 'staged' as const };
    await press({ op: 'open-changes', vcs: 'git', repoPath: REPO, file });
    expect(api['getProjectGitDiff']).toHaveBeenLastCalledWith('p1', REPO, 'src/cart.ts', 'staged');
    expect(graphOf('p1')['pendingUncommittedRepo']).toBe(REPO);
    expect(gitOf('p1').selectedFiles.get(REPO)).toBe('staged\0src/cart.ts');
    expect(gitOf('p1').selectionHint.get(REPO)).toEqual({ side: '', path: 'src/cart.ts', index: 0 });
    await press({ op: 'open-changes', vcs: 'git', repoPath: REPO, file: { ...file, side: 'unstaged' } });
    expect(api['getProjectGitDiff']).toHaveBeenLastCalledWith('p1', REPO, 'src/cart.ts', 'unstaged');
  });

  test('its changes say that a file has none any more', async () => {
    openPage({ getProjectGitDiff: { error: 'File is not currently changed' } });
    const file = { path: 'src/cart.ts', oldPath: null, code: ' M', kind: 'modified' as const, side: 'staged' as const };
    expect(await press({ op: 'open-changes', vcs: 'git', repoPath: REPO, file })).toBe(false);
    expect(said()).toEqual(['This file has no changes any more.']);
    expect(readAgain()).toEqual(SOURCES);
    // A folder of new files has no diff to look at, and without a repository the History knows which one it shows.
    expect(await press({ op: 'open-changes', vcs: 'git', repoPath: REPO, file: { ...file, path: 'docs/' } })).toBe(true);
    await press({ op: 'open-changes', vcs: 'git' });
    expect(graphOf('p1')['pendingUncommittedRepo']).toBe('/work/shown');
    await press({ op: 'open-changes', vcs: 'git', file });
    expect(gitOf('p1').selectedFiles.size).toBe(1);
  });

  test('its merged worktrees open in their list, once they are read', async () => {
    at.worktrees = [{ mainPath: '/work/main' }];
    page.reload.mockImplementation(() => { expect(page.merged).not.toHaveBeenCalled(); return Promise.resolve(); });
    expect(await press({ op: 'open-merged', repoPath: REPO, mainPath: '/work/main' })).toBe(true);
    expect(page.setProjectGitView).toHaveBeenCalledWith('p1', 'worktrees', REPO);
    expect(page.reload).toHaveBeenCalledExactlyOnceWith(PROJECT, { passive: true });
    expect(page.merged).toHaveBeenCalledExactlyOnceWith(PROJECT, { mainPath: '/work/main' });
    openPage();
    // Where there are none, the view says why.
    expect(await press({ op: 'open-merged', repoPath: REPO, mainPath: '/work/main' })).toBe(true);
    expect(page.merged).not.toHaveBeenCalled();
    at.tab = 'overview';
    at.worktrees = [];
    expect(await press({ op: 'open-merged', repoPath: REPO, mainPath: '/work/main' })).toBe(false);
    expect(said()).toEqual(['This repository is no longer in the project.']);
  });
});

describe('a job of the factory', () => {
  const jobs = [{ id: 'j1', stage: 'needs-info' }, { id: 'j2', stage: 'build' }];
  test('opens in its panel, or where it asks', async () => {
    openPage({ getFactoryState: { jobs } });
    await press({ op: 'open-job', jobId: 'j2' });
    expect(wantedJob('p1')).toBe('j2');
    await press({ op: 'open-job', jobId: 'j1', at: 'answer' });
    expect(wantedAsk('p1', 'j1')).toBe('answer');
    expect(page.showProjectTab).toHaveBeenLastCalledWith(PROJECT, 'factory');
  });

  test('that is gone, or has its answer, is said', async () => {
    openPage({ getFactoryState: { jobs } });
    expect(await press({ op: 'open-job', jobId: 'j9' })).toBe(false);
    expect(await press({ op: 'open-job', jobId: 'j2', at: 'answer' })).toBe(false);
    expect(said()).toEqual(['This job is no longer there.', 'This question is no longer open: it was answered, or the job went on.']);
    expect(page.showProjectTab).not.toHaveBeenCalled();
    // The tab says why the factory cannot be read.
    openPage({ getFactoryState: { error: 'busy' } });
    expect(await press({ op: 'open-job', jobId: 'j9' })).toBe(true);
  });
});

describe('something to start', () => {
  const item = { id: 'i1', line: 2, text: 'Write the form', done: false };
  const data = {
    trackerPath: '', planPath: '', todosPath: '', todos: [{ id: 't1', line: 1, text: 'Call the bank', done: false }],
    plan: { phases: [{ id: 'f1', line: 1, title: 'Checkout', done: false, ticked: 0, items: [item] }, { id: 'f2', line: 5, title: 'Search', done: false, ticked: 0, items: [] }], done: 0, total: 2, next: null },
  };
  test('is a session, a task or a place of its own, beside the button', async () => {
    page.taskPseudoProject.mockReturnValue('the tasks of the shop');
    await press({ op: 'new-session' });
    expect(page.showNewSessionMenu).toHaveBeenCalledExactlyOnceWith(PROJECT, null, button());
    await press({ op: 'pick-task' });
    expect(page.showTaskPopover).toHaveBeenCalledExactlyOnceWith('the tasks of the shop', button());
    await press({ op: 'open-page', page: 'schedules' });
    expect(page.showProjectScheduleMenu).toHaveBeenCalledExactlyOnceWith(PROJECT, button());
    await press({ op: 'open-page', page: 'stats' });
    expect(page.showStatsPage).toHaveBeenCalledOnce();
    await press({ op: 'open-page', page: 'task-manager' });
    expect(page.openTaskManager).toHaveBeenCalledOnce();
    at.processViewer = false;
    expect(await press({ op: 'open-page', page: 'task-manager' })).toBe(true);
  });

  test('is an agent on an item, a phase or a todo of the plan', async () => {
    page.loadProjectPlan.mockResolvedValue({ data, error: null });
    page.phasePrompt.mockReturnValue('do the phase');
    page.todoPrompt.mockReturnValue('do the todo');
    await press({ op: 'start-plan-item', file: 'plan', id: 'i1' });
    expect(page.showStartItemMenu).toHaveBeenLastCalledWith(PROJECT, { kind: 'plan', itemText: 'Write the form', prompt: expect.stringContaining('Write the form') as unknown }, button());
    await press({ op: 'start-plan-item', file: 'plan', id: 'f2' });
    expect(page.showStartItemMenu).toHaveBeenLastCalledWith(PROJECT, { kind: 'plan', itemText: 'Search', prompt: 'do the phase' }, button());
    await press({ op: 'start-plan-item', file: 'todos', id: 't1' });
    expect(page.showStartItemMenu).toHaveBeenLastCalledWith(PROJECT, { kind: 'todos', itemText: 'Call the bank', prompt: 'do the todo' }, button());
    expect(await press({ op: 'start-plan-item', file: 'plan', id: 'gone' })).toBe(false);
    expect(await press({ op: 'start-plan-item', file: 'todos', id: 'gone' })).toBe(false);
    page.loadProjectPlan.mockResolvedValue({ data: null, error: 'The plan is locked' });
    expect(await press({ op: 'start-plan-item', file: 'plan', id: 'i1' })).toBe(false);
    page.loadProjectPlan.mockResolvedValue({ data: null, error: null });
    expect(await press({ op: 'start-plan-item', file: 'plan', id: 'i1' })).toBe(false);
    expect(said()).toEqual(['This item is no longer in the plan.', 'This todo is no longer there.', 'The plan is locked', 'Could not read the plan']);
    expect(page.showStartItemMenu).toHaveBeenCalledTimes(3);
  });
});

describe('a session', () => {
  test('opens when the app knows it, its conversation when it does not', async () => {
    at.knownIds.add('s1');
    at.openIds.add('s2');
    await press({ op: 'open-session', id: 's1' });
    await press({ op: 'open-session', id: 's2', title: 'Orders' });
    expect(callsOf(page.openInApp)).toEqual([[{ kind: 'session', sessionId: 's1' }], [{ kind: 'session', sessionId: 's2' }]]);
    await press({ op: 'open-session', id: 's3', title: 'Invoices' });
    expect(page.openConversation).toHaveBeenCalledExactlyOnceWith('s3', 'Invoices');
    expect(await press({ op: 'open-session', id: 's4' })).toBe(false);
    expect(said()).toEqual(['This session is no longer here.']);
    expect(readAgain()).toEqual(SOURCES);
  });

  test('is one of a list, whose choices change once its cards are there', async () => {
    page.setOverviewPrefs.mockImplementation(() => { expect(page.showProjectCards).toHaveBeenCalledWith(PROJECT); });
    await press({ op: 'open-sessions', step: 'attention', withClosed: true });
    const patch = callArg(page.setOverviewPrefs, 0, 0);
    expect(patch).toMatchObject({ includeClosed: true, group: { by: 'next', collapsed: expect.arrayContaining(['later', 'mine']) as string[] } });
    expect(patch).not.toMatchObject({ group: { collapsed: expect.arrayContaining(['attention']) as string[] } });
    expect(await press({ op: 'open-agent-setup' })).toBe(true);
    expect(page.openAgentSetup).toHaveBeenCalledExactlyOnceWith('p1');
  });
});

describe('a file', () => {
  test('of the project opens in the editor of the Files tab', async () => {
    expect(await press({ op: 'open-file', path: '/work/shop-api/src/cart.ts' })).toBe(true);
    expect(page.selectProjectFile).toHaveBeenLastCalledWith(PROJECT, 'src/cart.ts', '/work/shop-api');
    expect(page.showProjectTab).toHaveBeenLastCalledWith(PROJECT, 'files');
    expect(page.openFileInProjectEditor).toHaveBeenLastCalledWith(PROJECT, 'src/cart.ts', { allowExternal: true, root: '/work/shop-api' });
    await press({ op: 'open-file', path: 'plan.md' });
    expect(page.openFileInProjectEditor).toHaveBeenLastCalledWith(PROJECT, 'plan.md', { allowExternal: true, root: '/work/shop' });
    // A project with no other folder.
    await press({ op: 'open-file', path: '/work/blog/post.md' }, { project: OTHER });
    expect(page.openFileInProjectEditor).toHaveBeenLastCalledWith(OTHER, 'post.md', { allowExternal: true, root: '/work/blog' });
    expect(await press({ op: 'open-file', path: '/etc/hosts' })).toBe(false);
    expect(said()).toEqual(['This file is not in a folder of the project.']);
  });

  test('to write is made only once it is saved', async () => {
    await press({ op: 'write-file', name: 'note.md' });
    expect(page.openProjectNote).toHaveBeenCalledExactlyOnceWith(PROJECT);
    openPage({ listProjectDirectory: { ok: true, entries: [{ name: 'CLAUDE.md' }] } });
    await press({ op: 'write-file', name: 'CLAUDE.md' });
    expect(page.addTab).not.toHaveBeenCalled();
    await press({ op: 'write-file', name: 'memory.md' });
    expect(page.addTab).toHaveBeenCalledExactlyOnceWith('/work/shop/memory.md', { projectId: 'p1', root: '/work/shop', rel: 'memory.md' });
    expect(page.fillTab).toHaveBeenCalledExactlyOnceWith({ loaded: false }, '', { missing: true });
    expect(page.openFileInProjectEditor).toHaveBeenLastCalledWith(PROJECT, 'memory.md', { allowExternal: true, root: '/work/shop' });
    // What is being written of it already stays.
    at.isTabLoaded = true;
    await press({ op: 'write-file', name: 'memory.md' });
    expect(page.fillTab).toHaveBeenCalledOnce();
    // A folder that cannot be read says nothing of its files.
    openPage({ listProjectDirectory: undefined });
    expect(await press({ op: 'write-file', name: 'memory.md' })).toBe(true);
    expect(page.addTab).not.toHaveBeenCalled();
  });
});

describe('a commit', () => {
  const shop = { path: '/work/shop', branch: 'main', changes: [{ staged: true }, { staged: false }] };
  const press1 = (getProjectGitInfo: unknown, repoPath?: string): Promise<boolean> => {
    openPage({ getProjectGitInfo });
    return press({ op: 'commit', ...(repoPath && { repoPath }) });
  };

  test('of the only repository opens its dialog, or its changes where nothing is staged', async () => {
    expect(await press1({ repositories: [shop] })).toBe(true);
    expect(page.openCommitDialog).toHaveBeenCalledExactlyOnceWith({ projectId: 'p1', repoPath: '/work/shop' });
    expect(await press1({ repositories: [{ ...shop, changes: [{ staged: false }] }] })).toBe(true);
    expect(page.openCommitDialog).not.toHaveBeenCalled();
    expect(graphOf('p1')['pendingUncommittedRepo']).toBe('/work/shop');
  });

  test('asks which of more repositories, and says what each has', async () => {
    const api2 = { path: '/work/shop-api', branch: '', changes: [{ staged: false }] };
    await press1({ repositories: [shop, api2, { path: '/work/docs', changes: [] }, { path: '/work/notes', git: false }, { path: 3 }] });
    expect(menu().map(({ label, disabled }) => [label, disabled ?? false])).toEqual([['shop · main', false], ['shop-api', false], ['docs (nothing to commit)', true]]);
    expect(callArg(page.showContextMenu, 0, 1)).toEqual({ anchor: button() });
    await pick('shop · main');
    expect(page.openCommitDialog).toHaveBeenCalledExactlyOnceWith({ projectId: 'p1', repoPath: '/work/shop' });
    await pick('shop-api');
    expect(page.setProjectGitView).toHaveBeenCalledExactlyOnceWith('p1', 'history', '/work/shop-api');
    // Why what was picked could not be done is told there.
    page.openCommitDialog.mockImplementation(() => { throw new Error('No name is set in git.'); });
    await pick('shop · main');
    expect(said()).toEqual(['No name is set in git.']);
  });

  test.each([
    [{ repositories: [shop] }, '/work/shop-api', 'This project has no Git repository.'],
    [{ repositories: [{ path: '/work/shop' }] }, undefined, 'There is nothing to commit.'],
    [{ repositories: null }, undefined, 'This project has no Git repository.'],
    [{ error: 'git is not installed' }, undefined, 'git is not installed'],
  ])('of %o in %s says why it cannot be', async (answer, repoPath, words) => {
    expect(await press1(answer, repoPath)).toBe(false);
    expect(said()).toEqual([words]);
  });
});

describe('a new pull request', () => {
  type Dialog = { repo: string; api: Record<'branches' | 'create', (given: unknown) => unknown>; onCreated: (answer: { message?: string }) => void; onClosed: () => void };
  const dialog = (): Dialog => unchecked<Dialog>(callArg(page.openNewPullRequest, callsOf(page.openNewPullRequest).length - 1, 0));

  test('of GitHub is written over the Overview, on the remote that was chosen', async () => {
    openPage({ getProjectForges: { repositories: [{ path: REPO, github: true }] } });
    page.chosenRemote.mockReturnValue('upstream');
    await press({ op: 'new-pull-request' });
    const { repo, api: calls, onCreated, onClosed } = dialog();
    expect(repo).toBe('shop');
    calls.branches('ma');
    calls.create({ title: 'Fix' });
    expect(callsOf(page.prApi)).toEqual([
      ['getPullRequestBranches', 'p1', REPO, { remote: 'upstream', query: 'ma' }],
      ['editPullRequest', 'p1', REPO, { remote: 'upstream', kind: 'create', title: 'Fix' }],
    ]);
    onClosed();
    onCreated({ message: 'Created #12' });
    onCreated({});
    expect(callsOf(page.gitCommitToast)).toEqual([['Created #12'], ['Pull request created.']]);
    expect(readAgain()).toContain('pulls');
    page.chosenRemote.mockReturnValue(null);
    await press({ op: 'new-pull-request', repoPath: REPO });
    dialog().api.branches('ma');
    expect(page.prApi).toHaveBeenLastCalledWith('getPullRequestBranches', 'p1', REPO, { query: 'ma' });
  });

  test('asks for the service of a repository on both, and goes to the page of GitLab', async () => {
    openPage({ getProjectForges: { repositories: [{ path: REPO, github: true, gitlab: true }, { path: '/work/docs' }] } });
    await press({ op: 'new-pull-request' });
    expect(menu().map(({ label }) => label)).toEqual(['shop · GitHub', 'shop · GitLab']);
    await pick('shop · GitLab');
    expect(newMrs.of('p1', REPO)).toBe(true);
    openPage({ getProjectForges: { repositories: [{ path: '/work/docs' }] } });
    expect(await press({ op: 'new-pull-request' })).toBe(false);
    expect(said()).toEqual(['No repository of this project is on GitHub or on GitLab.']);
  });
});

test('a schedule opens in its dialog, or is said to be gone', async () => {
  page.loadSchedules.mockResolvedValue([{ id: 'c1', name: 'Nightly' }]);
  await press({ op: 'open-schedule', id: 'c1' });
  expect(page.showScheduleDialog).toHaveBeenCalledExactlyOnceWith({ schedule: { id: 'c1', name: 'Nightly' }, project: PROJECT });
  expect(await press({ op: 'open-schedule', id: 'c2' })).toBe(false);
  expect(said()).toEqual(['This schedule is no longer there.']);
});

describe('a symbol of the code graph', () => {
  const action: Action = { op: 'open-symbol', folder: REPO, name: 'shop.cart.total' };
  test('opens in the Search of its tab', async () => {
    openPage({ knowledgeQuery: { ok: true } });
    await press(action);
    expect(api['knowledgeQuery']).toHaveBeenCalledExactlyOnceWith('p1', REPO, 'get_code_snippet', { qualified_name: 'shop.cart.total', source_mode: 'outline', max_lines: 1 });
    expect(page.showProjectTab).toHaveBeenCalledWith(PROJECT, 'knowledge');
    expect(page.knShowSymbol).toHaveBeenCalledExactlyOnceWith(PROJECT, REPO, 'shop.cart.total');
  });

  test.each([
    [{ ok: false, code: 'not-indexed' }, 'This function is no longer in the code graph.', 1],
    [{ ok: false, code: 'cbm-tool-error' }, 'This function is no longer in the code graph.', 1],
    [{ ok: false, error: 'It stopped' }, 'It stopped', 0],
    [{ ok: false }, 'codebase-memory-mcp did not answer.', 0],
  ])('that answers %o is not opened', async (knowledgeQuery, words, times) => {
    openPage({ knowledgeQuery });
    expect(await press(action)).toBe(false);
    expect(said()).toEqual([words]);
    expect(readAgain()).toHaveLength(times);
    expect(page.showProjectTab).not.toHaveBeenCalled();
  });
});
