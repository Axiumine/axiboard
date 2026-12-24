// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git tab's shell (workspace.ts) that its golden does not reach: the states of the views it hands the repositories
// to, the repositories carried from one view to the next, the code of a diff in the editors' colours
// and the confirm dialog.
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { GitViewId } from '../../../../shared/src/git-views';
import type { RepoForges } from '../../../../shared/src/remote/dto-issues';
import { actTabState } from '../actions/tab/controller';
import { gitlabTabState } from '../gitlab/model';
import type { GitlabView } from '../gitlab/model';
import type { RepoTabRepo } from '../../ui/RepoTabs';
import * as GitlabMount from '../gitlab/mount';
import { issuesTabState } from '../issues/model';
import * as IssuesMount from '../issues/mount';
import * as ActionsMount from '../actions/tab/mount';
import * as GitGraphData from '../git-graph/data';
import { gitGraphState } from '../git-graph/state';
import * as PullRequestsTab from '../pull-requests/tab';
import { prTabState } from '../pull-requests/tab';
import * as WorktreesTab from '../worktrees/worktrees-tab';
import { wtTabState } from '../worktrees/worktrees-actions';
import { publishRepoRow, readForges, resetGitBars } from './bar-state';
import * as Parts from './GitWorkspaceParts';
import {
  gitChangesConfirm, gitDiffLines, gitTabState, installGitWorkspace, pageDeps, projectGitView, renderProjectGitWorkspace, setProjectGitView, shownGitRepo,
} from './workspace';
import { functionsOf, must } from '../../../../testing/must';

type Repo = { selectedRepo?: string | null; selectedRepos?: string[] };
/** A view's drawing function, replaced by one that draws nothing: the whole module is given, so it is the one a view is looked up in. */
function spyView(module: object, name: string): Mock {
  return vi.spyOn(functionsOf(module), name).mockImplementation(() => undefined);
}

let n = 0;
const fresh = (): string => `ws-cov-${n++}`;

/** What main answers of the services of the project's repositories. */
function on(repos: Record<string, Partial<RepoForges>>) {
  const answer = { ok: true, repositories: Object.entries(repos).map(([repo, forges]) => ({ path: repo, github: false, gitlab: false, otherHosts: [], ...forges })) };
  const getProjectForges = vi.fn(() => Promise.resolve(answer));
  Object.assign(window, { api: { getProjectForges } });
  return getProjectForges;
}

/** Let the reads and what they move finish. */
const settled = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });

afterEach(() => {
  vi.restoreAllMocks();
  resetGitBars();
  Reflect.deleteProperty(window, 'api');
  Reflect.deleteProperty(window, 'cmHighlightLines');
  document.body.replaceChildren();
});

describe('the states of the views', () => {
  test('each view\'s own state of the project, by its own module', () => {
    const id = fresh();
    expect(pageDeps.gitGraphState(id)).toBe(gitGraphState(id));
    expect(pageDeps.prTabState(id)).toBe(prTabState(id));
    expect(pageDeps.wtTabState(id)).toBe(wtTabState(id));
    expect(pageDeps.actTabState(id)).toBe(actTabState(id));
    expect(pageDeps.issuesTabState(id)).toBe(issuesTabState(id));
    expect(pageDeps.gitlabTabState(id)).toBe(gitlabTabState(id));
  });
});

describe('the view the tab draws into its body', () => {
  test.each([
    ['history', GitGraphData, 'renderProjectGitGraphTab'],
    ['worktrees', WorktreesTab, 'renderProjectWorktreesTab'],
    ['pulls', PullRequestsTab, 'renderProjectPullRequestsTab'],
    ['actions', ActionsMount, 'renderProjectActionsTab'],
    ['issues', IssuesMount, 'renderProjectIssuesTab'],
  ] as const)('%s is drawn by %s, into the body under the bar', (view, module, name) => {
    const id = fresh();
    const draw = spyView(module, name);
    gitTabState(id).workspaceView = view;
    const body = document.createElement('div');
    const project = { id };
    renderProjectGitWorkspace(project, body);
    expect(body.className).toBe('ws-body git-workspace-body');
    expect(draw).toHaveBeenCalledWith(project, body.querySelector('#git-workspace-view'));
    expect(body.querySelector(`#git-workspace-${view}-tab`)?.classList.contains('active')).toBe(true);
  });

  test.each([['gitlab-mrs', 'mrs'], ['gitlab-issues', 'issues'], ['gitlab-pipelines', 'pipelines']] as const)('%s is GitLab\'s %s view', (view, name) => {
    const id = fresh();
    const draw = vi.spyOn(GitlabMount, 'renderGitlabView').mockImplementation(() => undefined);
    gitTabState(id).workspaceView = view;
    const body = document.createElement('div');
    renderProjectGitWorkspace({ id }, body);
    expect(draw).toHaveBeenCalledWith({ id }, body.querySelector('#git-workspace-view'), name);
    expect(body.querySelector(`#git-workspace-${view}-tab`)?.classList.contains('active')).toBe(true);
  });

  test('picking another view draws it, and picking the one shown does nothing', async () => {
    const id = fresh();
    const pulls = spyView(PullRequestsTab, 'renderProjectPullRequestsTab');
    spyView(GitGraphData, 'renderProjectGitGraphTab');
    on({ '/w/a': { github: true } });
    const body = document.createElement('div');
    renderProjectGitWorkspace({ id }, body);
    await settled();
    must(body.querySelector<HTMLElement>('#git-workspace-history-tab')).click();
    expect(pulls).not.toHaveBeenCalled();
    must(body.querySelector<HTMLElement>('#git-workspace-pulls-tab')).click();
    expect(projectGitView(id)).toBe('pulls');
    expect(pulls).toHaveBeenCalledTimes(1);
    expect(body.querySelector('#git-workspace-pulls-tab')?.getAttribute('aria-selected')).toBe('true');
  });
});

describe('setProjectGitView carries the repositories shown to the next view', () => {
  let states: Record<'history' | 'pulls' | 'worktrees' | 'actions', Repo>;
  let id: string;

  beforeEach(() => {
    id = fresh();
    states = { history: {}, pulls: {}, worktrees: {}, actions: {} };
    vi.spyOn(pageDeps, 'gitGraphState').mockImplementation(() => states.history);
    vi.spyOn(pageDeps, 'prTabState').mockImplementation(() => states.pulls);
    vi.spyOn(pageDeps, 'wtTabState').mockImplementation(() => states.worktrees);
    vi.spyOn(pageDeps, 'actTabState').mockImplementation(() => states.actions);
  });

  const go = (from: string, to: string) => {
    gitTabState(id).workspaceView = from;
    setProjectGitView(id, to);
    expect(projectGitView(id)).toBe(to);
  };

  test('a project without an id, or a view that does not exist, changes nothing', () => {
    setProjectGitView(null, 'pulls');
    setProjectGitView({}, 'pulls');
    setProjectGitView(id, 'changes');
    expect(projectGitView(id)).toBe('history');
    expect(projectGitView(null)).toBe('history');
    expect(projectGitView({ id })).toBe('history');
  });

  test('the repository shown is the one of the view the tab is on', () => {
    expect(shownGitRepo(id)).toBeNull();
    states.history.selectedRepo = '/w/a';
    states.pulls.selectedRepo = '/w/b';
    expect(shownGitRepo(id)).toBe('/w/a');
    gitTabState(id).workspaceView = 'pulls';
    expect(shownGitRepo(id)).toBe('/w/b');
  });

  test('the primary repository goes to a view that shows one repository only', () => {
    states.history.selectedRepo = '/w/a';
    states.history.selectedRepos = ['/w/a', '/w/b'];
    go('history', 'actions');
    expect(states.actions).toEqual({ selectedRepo: '/w/a' });
  });

  test('nothing is carried from the same state, from a view without a repository, or into a missing state', () => {
    go('history', 'pulls');
    expect(states.pulls).toEqual({});
    states.history.selectedRepo = '/w/a';
    states.pulls = states.history;
    go('history', 'pulls');
    expect(states.pulls).toEqual({ selectedRepo: '/w/a' });
    Reflect.set(states, 'pulls', undefined);
    go('history', 'pulls');
  });

  test('every repository shown goes to another view that shows several', () => {
    states.history.selectedRepo = '/w/a';
    states.history.selectedRepos = ['/w/a', '/w/b'];
    go('history', 'pulls');
    expect(states.pulls).toEqual({ selectedRepo: '/w/a', selectedRepos: ['/w/a', '/w/b'] });
    expect(states.pulls.selectedRepos).not.toBe(states.history.selectedRepos);
  });

  test('GitLab\'s three views share one repository, which comes and goes as the others\'', () => {
    const gitlab: Repo = {};
    vi.spyOn(pageDeps, 'gitlabTabState').mockImplementation(() => gitlab);
    states.history = { selectedRepo: '/w/a', selectedRepos: ['/w/a', '/w/b'] };
    go('history', 'gitlab-mrs');
    expect(gitlab).toEqual({ selectedRepo: '/w/a' });
    go('gitlab-mrs', 'gitlab-issues');
    expect(gitlab).toEqual({ selectedRepo: '/w/a' });
    gitlab.selectedRepo = '/w/b';
    go('gitlab-issues', 'history');
    expect(states.history).toEqual({ selectedRepo: '/w/b', selectedRepos: ['/w/a', '/w/b'] });
  });

  test('a repository named goes alone, whatever the view left shows', () => {
    states.history = { selectedRepo: '/w/a', selectedRepos: ['/w/a', '/w/b'] };
    setProjectGitView(id, 'pulls', '/w/c');
    expect(states.pulls).toEqual({ selectedRepo: '/w/c', selectedRepos: ['/w/c'] });
  });

  test('Pull Requests takes only the repositories on GitHub of those shown, once that is known', async () => {
    states.history = { selectedRepo: '/w/hub', selectedRepos: ['/w/hub', '/w/lab', '/w/both'] };
    go('history', 'pulls');
    expect(states.pulls.selectedRepos).toEqual(['/w/hub', '/w/lab', '/w/both']);
    on({ '/w/hub': { github: true }, '/w/lab': { gitlab: true }, '/w/both': { github: true, gitlab: true } });
    await readForges(id);
    go('history', 'pulls');
    expect(states.pulls).toEqual({ selectedRepo: '/w/hub', selectedRepos: ['/w/hub', '/w/both'] });
  });

  test('a view that shows several keeps its own, when it already shows the repository handed over', () => {
    states.actions.selectedRepo = '/w/b';
    states.pulls = { selectedRepo: '/w/a', selectedRepos: ['/w/a', '/w/c'] };
    go('actions', 'pulls');
    expect(states.pulls.selectedRepo).toBe('/w/b');
    expect(states.pulls.selectedRepos).toContain('/w/b');
  });

  test('from Actions into the History, with a list of the repositories, or with the repository alone, or with none', () => {
    states.actions.selectedRepo = '/w/b';
    states.history = { selectedRepo: '/w/a', selectedRepos: ['/w/a'] };
    go('actions', 'history');
    expect(states.history.selectedRepos).toContain('/w/b');
    states.history = { selectedRepo: '/w/a' };
    go('actions', 'history');
    expect(states.history.selectedRepos).toContain('/w/b');
    states.history = {};
    go('actions', 'history');
    expect(states.history.selectedRepo).toBe('/w/b');
    states.history = { selectedRepo: '/w/a' };
    states.worktrees = { selectedRepos: [] };
    states.pulls = { selectedRepo: '/w/c', selectedRepos: [] };
    states.history.selectedRepos = [];
    states.actions.selectedRepo = '/w/c';
    go('history', 'worktrees');
    expect(states.worktrees.selectedRepos).toBeDefined();
  });
});

describe('the repositories on top, and the views of the one shown', () => {
  const REPOS = ['hub', 'lab', 'both', 'none', 'own'].map(name => ({ path: `/w/${name}` }));
  const FORGES = { '/w/hub': { github: true }, '/w/lab': { gitlab: true }, '/w/both': { github: true, gitlab: true }, '/w/none': {}, '/w/own': { otherHosts: ['git.example.com'] } };
  let id: string;
  let body: HTMLElement;
  let drawn: string[];
  const states = new Map<string, Repo>();
  const stateOf = (key: string): Repo => { const state = states.get(key) ?? {}; states.set(key, state); return state; };

  /** A view that shows its state's repository, the first one until it has one, and gives its row as the real ones do. */
  const view = (key: string, name: GitViewId, multi = false) => (project: { id: string }) => {
    drawn.push(name);
    const state = stateOf(key);
    const publish = () => {
      const primary = state.selectedRepo ?? '/w/hub';
      if (multi) state.selectedRepo = primary;
      publishRepoRow(project.id, name, {
        repos: REPOS, multi, selection: { primary, paths: state.selectedRepos ?? [primary] },
        onOnly: (repo) => { Object.assign(state, { selectedRepo: repo.path }, multi ? { selectedRepos: [repo.path] } : {}); publish(); },
        onToggle: (repo) => { state.selectedRepos = [...(state.selectedRepos ?? [primary]), repo.path]; publish(); return true; },
      });
    };
    publish();
  };

  beforeEach(() => {
    id = fresh();
    drawn = [];
    states.clear();
    body = document.body.appendChild(document.createElement('div'));
    const deps: Record<string, (...args: never[]) => unknown> = pageDeps;
    const put = (name: string, value: (...args: never[]) => unknown) => { vi.spyOn(deps, name).mockImplementation(value); };
    put('gitGraphState', () => stateOf('history'));
    put('prTabState', () => stateOf('pulls'));
    put('wtTabState', () => stateOf('worktrees'));
    put('issuesTabState', () => stateOf('issues'));
    put('actTabState', () => stateOf('actions'));
    put('gitlabTabState', () => stateOf('gitlab'));
    put('renderProjectGitGraphTab', view('history', 'history', true));
    put('renderProjectPullRequestsTab', view('pulls', 'pulls', true));
    put('renderProjectWorktreesTab', view('worktrees', 'worktrees', true));
    put('renderProjectIssuesTab', view('issues', 'issues'));
    put('renderProjectActionsTab', view('actions', 'actions'));
    put('renderGitlabView', (project: { id: string }, _body: HTMLElement, name: GitlabView) => { view('gitlab', `gitlab-${name}`)(project); });
  });

  const open = async () => { act(() => { renderProjectGitWorkspace({ id }, body); }); await settled(); };
  const tabs = () => [...body.querySelectorAll('.git-workspace-nav-btn')].map(tab => tab.textContent);
  const shown = () => body.querySelector('.git-workspace-nav-btn.active')?.textContent;
  const repo = () => body.querySelector('.gg-repo-option.primary')?.textContent;
  const click = async (selector: string) => { act(() => { body.querySelector<HTMLElement>(selector)?.click(); }); await settled(); };
  const pickRepo = (name: string) => click(`.gg-repo-name[title="/w/${name}"]`);
  const pickView = (name: GitViewId) => click(`#git-workspace-${name}-tab`);

  test('the row of repositories is above the bar, and the bar has the views of the repository shown', async () => {
    on(FORGES);
    await open();
    expect([...body.children].map(el => el.className)).toEqual(['git-workspace-repos', 'git-workspace-subnav', 'git-workspace-view']);
    expect(body.querySelectorAll('.gg-repo-picker')).toHaveLength(1);
    expect(tabs()).toEqual(['History', 'Worktrees', 'GH Pull Requests', 'GH Issues', 'GH Actions']);
    await pickRepo('lab');
    expect(tabs()).toEqual(['History', 'Worktrees', 'GLab Merge Requests', 'GLab Issues', 'GLab Pipelines']);
    expect(shown()).toBe('History');
    await pickRepo('both');
    expect(tabs()).toHaveLength(8);
    expect(body.querySelector('.git-workspace-note')).toBeNull();
  });

  test('from a view of GitHub a repository on GitLab opens the one in its place, and back', async () => {
    on(FORGES);
    await open();
    for (const [github, gitlab] of [['pulls', 'GLab Merge Requests'], ['issues', 'GLab Issues'], ['actions', 'GLab Pipelines']] as const) {
      await pickView(github);
      const before = shown();
      await pickRepo('lab');
      expect([shown(), repo()]).toEqual([gitlab, 'lab']);
      await pickRepo('hub');
      expect([shown(), repo()]).toEqual([before, 'hub']);
    }
    await pickRepo('none');
    expect([shown(), repo()]).toEqual(['History', 'none']);
  });

  test('the tab drawn again, as the page does when its data changes, has the clicks of the view drawn now', async () => {
    on(FORGES);
    await open();
    const picks = () => vi.fn<(repo: RepoTabRepo) => boolean>();
    const first = picks();
    const second = picks();
    const draws = [first, second];
    vi.mocked(pageDeps.renderProjectGitGraphTab).mockImplementation((project: { id: string }) => {
      const picked = draws.shift() ?? picks();
      publishRepoRow(project.id, 'history', { repos: REPOS, multi: true, selection: { primary: '/w/hub', paths: ['/w/hub'] }, onOnly: picked, onToggle: picked });
    });
    await open();
    await open();
    await pickRepo('both');
    await click('.gg-repo-check[aria-label="Also show lab"]');
    expect(first).not.toHaveBeenCalled();
    expect(second.mock.calls.map(([repo]) => repo.path)).toEqual(['/w/both', '/w/lab']);
  });

  test('a repository with both keeps the view it is on', async () => {
    on(FORGES);
    await open();
    await pickRepo('lab');
    await pickView('gitlab-issues');
    await pickRepo('both');
    expect([shown(), repo()]).toEqual(['GLab Issues', 'both']);
  });

  test('Pull Requests has no checkbox on a repository that is not on GitHub; History has one on each', async () => {
    on(FORGES);
    await open();
    expect(body.querySelectorAll('.gg-repo-check')).toHaveLength(5);
    await click('.gg-repo-check[aria-label="Also show lab"]');
    await pickView('pulls');
    expect([...body.querySelectorAll('.gg-repo-check')].map(box => box.getAttribute('aria-label'))).toEqual(['Hide hub', 'Also show both']);
    expect(stateOf('pulls').selectedRepos).toEqual(['/w/hub']);
  });

  test('a repository on neither says so, and how a server of one\'s own is made known; Read again asks afresh', async () => {
    const asked = on(FORGES);
    await open();
    await pickRepo('none');
    expect(tabs()).toEqual(['History', 'Worktrees']);
    expect(body.querySelector('.git-workspace-note')?.textContent).toBe('No GitHub or GitLab remoteRead again');
    await pickRepo('own');
    expect(body.querySelector('.git-workspace-note span')?.textContent).toBe('git.example.com: not a server known as GitHub or GitLab. If it is GitLab, run glab auth login --hostname git.example.com');
    asked.mockResolvedValue({ ok: true, repositories: [{ path: '/w/own', github: false, gitlab: true, otherHosts: [] }] });
    const button = () => body.querySelector<HTMLButtonElement>('[data-act="read-forges"]');
    act(() => { button()?.click(); });
    expect([button()?.disabled, button()?.textContent]).toEqual([true, 'Reading…']);
    await settled();
    expect(asked).toHaveBeenLastCalledWith(id, { fresh: true });
    expect(button()).toBeNull();
    expect(tabs()).toContain('GLab Issues');
  });

  test('a view whose repository turns out to be elsewhere goes to the one in its place, unless the tab was left', async () => {
    stateOf('issues').selectedRepo = '/w/lab';
    gitTabState(id).workspaceView = 'issues';
    on(FORGES);
    await open();
    expect([shown(), repo()]).toEqual(['GLab Issues', 'lab']);
    expect(drawn).toEqual(['issues', 'gitlab-issues']);

    id = fresh();
    stateOf('issues').selectedRepo = '/w/lab';
    gitTabState(id).workspaceView = 'issues';
    act(() => { renderProjectGitWorkspace({ id }, body); });
    body.remove();
    await settled();
    expect(projectGitView(id)).toBe('issues');
  });

  test('until the next view gives its row, the last one shows what was handed over, and a click opens that repository', async () => {
    on(FORGES);
    await open();
    await pickRepo('both');
    vi.mocked(pageDeps.renderProjectIssuesTab).mockImplementation(() => { drawn.push('issues: reading'); });
    await pickView('issues');
    expect([shown(), repo()]).toEqual(['GH Issues', 'both']);
    await click('.gg-repo-check[aria-label="Also show lab"]');
    expect(stateOf('history').selectedRepos).toEqual(['/w/both']);
    await pickRepo('hub');
    expect([shown(), repo(), stateOf('issues').selectedRepo]).toEqual(['GH Issues', 'hub', '/w/hub']);
    expect(drawn.slice(-2)).toEqual(['issues: reading', 'issues: reading']);
  });
});

describe('a diff in the editors\' colours', () => {
  const DIFF = ['diff --git a/a.js b/a.js', '--- a/a.js', '+++ b/a.js', '@@ -1,2 +1,3 @@', ' keep', '-gone', '+new', '+newer'].join('\n');
  const ADD_ONLY = ['@@ -0,0 +1,2 @@', '+one', '+two', '\\ No newline at end of file'].join('\n');

  test('a hunk that only adds has no old side to colour, and a highlighter that gives fewer lines leaves them empty', () => {
    const highlight = vi.fn((text: string) => text.split('\n').slice(0, 1).map(l => `<b>${l}</b>`));
    Object.assign(window, { cmHighlightLines: highlight });
    const out = gitDiffLines(ADD_ONLY, { filename: 'a.js' });
    expect(out).toContain('<span class="git-diff-sign">+</span><b>one</b>');
    expect(out).toContain('<span class="git-diff-line code add"><span class="git-diff-sign">+</span></span>');
    expect(highlight).toHaveBeenCalledTimes(1);
  });

  test('both sides of a hunk are coloured as wholes, the context on the new side', () => {
    Object.assign(window, { cmHighlightLines: (text: string) => text.split('\n').map(l => `<i>${l}</i>`) });
    const out = gitDiffLines(DIFF, { filename: 'a.js' });
    expect(out).toContain('<span class="git-diff-line code remove"><span class="git-diff-sign">-</span><i>gone</i></span>');
    expect(out).toContain('<span class="git-diff-line code"><span class="git-diff-sign"> </span><i>keep</i></span>');
    expect(out).toContain('<span class="git-diff-line header">');
  });
});

describe('the entry of the page', () => {
  test('has nothing to start', () => {
    expect(() => { installGitWorkspace(); }).not.toThrow();
  });
});

describe('the confirm dialog', () => {
  const buttons = () => ({
    cancel: document.querySelector<HTMLButtonElement>('.add-project-cancel-btn'),
    confirm: document.querySelector<HTMLButtonElement>('.gg-dialog-primary-danger'),
  });

  test('Confirm answers yes, and takes the dialog away', async () => {
    const answer = gitChangesConfirm({ title: 'Discard?', detail: 'Gone for good', confirm: 'Discard' });
    expect(document.querySelector('.gg-confirm-dialog h3')?.textContent).toBe('Discard?');
    expect(document.activeElement).toBe(buttons().cancel);
    buttons().confirm?.click();
    await expect(answer).resolves.toBe(true);
    expect(document.querySelector('.gg-confirm-dialog')).toBeNull();
  });

  test('Cancel and Escape answer no, once; another key does nothing', async () => {
    const first = gitChangesConfirm({ title: 't', detail: 'd', confirm: 'c' });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(document.querySelector('.gg-confirm-dialog')).not.toBeNull();
    buttons().cancel?.click();
    await expect(first).resolves.toBe(false);
    const second = gitChangesConfirm({ title: 't', detail: 'd', confirm: 'c' });
    const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    document.dispatchEvent(escape);
    await expect(second).resolves.toBe(false);
    expect(document.querySelector('.gg-confirm-dialog')).toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  });

  test('a second answer to the same dialog is ignored', async () => {
    const close = vi.fn();
    const answers: ((value: boolean) => void)[] = [];
    vi.spyOn(Parts, 'openGitChangesConfirmDialog').mockImplementation((props) => { answers.push(props.onAnswer); return { close }; });
    const answer = gitChangesConfirm({ title: 't', detail: 'd', confirm: 'c' });
    for (const value of [true, false]) answers[0]?.(value);
    await expect(answer).resolves.toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
  });

  test('a page without a body has nobody to ask: no', async () => {
    const body = document.body;
    body.remove();
    try {
      await expect(gitChangesConfirm({ title: 't', detail: 'd', confirm: 'c' })).resolves.toBe(false);
    } finally {
      document.documentElement.appendChild(body);
    }
  });
});
