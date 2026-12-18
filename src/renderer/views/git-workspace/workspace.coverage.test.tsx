// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git tab's shell (workspace.ts) that its golden does not reach: the states of the views it hands the repositories
// to, the repositories carried from one view to the next, the bar's markup, the code of a diff in the editors' colours
// and the confirm dialog.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { actTabState } from '../actions/tab/controller';
import { issuesTabState } from '../issues/model';
import * as IssuesMount from '../issues/mount';
import * as ActionsMount from '../actions/tab/mount';
import * as GitGraphData from '../git-graph/data';
import { gitGraphState } from '../git-graph/state';
import * as PullRequestsTab from '../pull-requests/tab';
import { prTabState } from '../pull-requests/tab';
import * as WorktreesTab from '../worktrees/worktrees-tab';
import { wtTabState } from '../worktrees/worktrees-actions';
import * as Parts from './GitWorkspaceParts';
import {
  gitChangesConfirm, gitDiffLines, gitTabState, gitWorkspaceNavHtml, installGitWorkspace, pageDeps, projectGitView, renderProjectGitWorkspace, setProjectGitView,
} from './workspace';

type Repo = { selectedRepo?: string | null; selectedRepos?: string[] };
let n = 0;
const fresh = (): string => `ws-cov-${n++}`;

afterEach(() => {
  vi.restoreAllMocks();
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
    const draw = vi.spyOn(module as unknown as Record<string, (...args: unknown[]) => void>, name).mockImplementation(() => undefined);
    gitTabState(id).workspaceView = view;
    const body = document.createElement('div');
    const project = { id };
    renderProjectGitWorkspace(project, body);
    expect(body.className).toBe('ws-body git-workspace-body');
    expect(draw).toHaveBeenCalledWith(project, body.querySelector('#git-workspace-view'));
    expect(body.querySelector(`#git-workspace-${view}-tab`)?.classList.contains('active')).toBe(true);
  });

  test('picking another view draws it, and picking the one shown does nothing', () => {
    const id = fresh();
    const pulls = vi.spyOn(PullRequestsTab, 'renderProjectPullRequestsTab').mockImplementation(() => undefined);
    vi.spyOn(GitGraphData, 'renderProjectGitGraphTab').mockImplementation(() => undefined);
    const body = document.createElement('div');
    renderProjectGitWorkspace({ id }, body);
    (body.querySelector('#git-workspace-history-tab') as HTMLElement).click();
    expect(pulls).not.toHaveBeenCalled();
    (body.querySelector('#git-workspace-pulls-tab') as HTMLElement).click();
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
    states.pulls = undefined as never;
    go('history', 'pulls');
  });

  test('every repository shown goes to another view that shows several', () => {
    states.history.selectedRepo = '/w/a';
    states.history.selectedRepos = ['/w/a', '/w/b'];
    go('history', 'pulls');
    expect(states.pulls).toEqual({ selectedRepo: '/w/a', selectedRepos: ['/w/a', '/w/b'] });
    expect(states.pulls.selectedRepos).not.toBe(states.history.selectedRepos);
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

describe('the bar of the views', () => {
  test('one button for each view, the shown one active', () => {
    const html = gitWorkspaceNavHtml('worktrees');
    expect(html.match(/git-workspace-nav-btn/g)).toHaveLength(5);
    expect(html).toContain('id="git-workspace-worktrees-tab" class="git-workspace-nav-btn active"');
    expect(html).toContain('id="git-workspace-history-tab" class="git-workspace-nav-btn"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('>Pull Requests</button>');
  });
});

describe('a diff in the editors\' colours', () => {
  const DIFF = ['diff --git a/a.js b/a.js', '--- a/a.js', '+++ b/a.js', '@@ -1,2 +1,3 @@', ' keep', '-gone', '+new', '+newer'].join('\n');
  const ADD_ONLY = ['@@ -0,0 +1,2 @@', '+one', '+two', '\\ No newline at end of file'].join('\n');

  test('a hunk that only adds has no old side to colour, and a highlighter that gives fewer lines leaves them empty', () => {
    const highlight = vi.fn((text: string) => text.split('\n').slice(0, 1).map(l => `<b>${l}</b>`));
    (window as unknown as Record<string, unknown>).cmHighlightLines = highlight;
    const out = gitDiffLines(ADD_ONLY, { filename: 'a.js' });
    expect(out).toContain('<span class="git-diff-sign">+</span><b>one</b>');
    expect(out).toContain('<span class="git-diff-line code add"><span class="git-diff-sign">+</span></span>');
    expect(highlight).toHaveBeenCalledTimes(1);
  });

  test('both sides of a hunk are coloured as wholes, the context on the new side', () => {
    (window as unknown as Record<string, unknown>).cmHighlightLines = (text: string) => text.split('\n').map(l => `<i>${l}</i>`);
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
