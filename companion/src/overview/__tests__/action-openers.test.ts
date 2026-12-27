// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Linking } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { LIST, useJobStore } from '@/factory/job-store';
import { useProjectUiStore } from '@/projects/ui-store';
import { useViewPrefs } from '@/sessions/list-prefs';
import type { SourceName } from '@axiboard/shared/overview/sources';
import type { Action } from '@axiboard/shared/overview/types';
import type { ActionOrigin, OverviewPage } from '../action-run';
import { runAction } from '../actions';
import { readSourcesAgain } from '../queries';
import { computer, useConnection } from '../testing/fake-connection';
import { hearAlerts, pageOf, projectOf, session } from '../testing/page';

const mockPush = jest.fn<(where: unknown) => void>();
const mockOpenNote = jest.fn<(projectId: string) => void>();

jest.mock('@/store/connection', () => jest.requireActual('@/overview/testing/fake-connection'));
jest.mock('expo-router', () => ({ router: { push: (where: unknown) => mockPush(where) } }));
// The modules the openers come from draw with these, whose native part a test does not have.
jest.mock('react-native-webview', () => ({ WebView: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/components/chat/ImageViewer', () => ({ ImageViewer: () => null, openImageViewer: () => {} }));
jest.mock('@/components/project/SwipeTabs', () => ({}));
jest.mock('@/notes/panel', () => ({ openNote: (projectId: string) => mockOpenNote(projectId) }));

let alerts: ReturnType<typeof hearAlerts>;

const uiOf = (projectId = 'p') => useProjectUiStore.getState().get(projectId);
const run = (action: Action, { page = pageOf(), ...origin }: Partial<ActionOrigin> & { page?: OverviewPage } = {}) => runAction(page, action, { sources: [], ...origin });

const forced = () => computer.callsOf('read-overview-source').map(([projectId, name, { force }]: any) => `${projectId}:${name}${force ? '!' : ''}`);

/** Has an Overview of the project that shows these answers. */
async function shows(answers: Partial<Record<SourceName, unknown>>): Promise<void> {
  computer.answers({ 'read-overview-source': (_id: string, name: SourceName) => ({ state: 'ready', value: answers[name], readAt: Date.now() }) });
  await readSourcesAgain('p', Object.keys(answers) as SourceName[]);
  computer.asked = [];
}

beforeEach(() => {
  computer.reset();
  computer.answers({ 'read-overview-source': () => ({ state: 'ready', value: {}, readAt: Date.now() }) });
  computer.changes();
  useProjectUiStore.setState({ byProject: {} });
  useJobStore.setState({ open: {}, asked: {}, writing: {}, views: {} });
  mockPush.mockReset();
  mockOpenNote.mockReset();
  alerts = hearAlerts();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('what a widget opens in a screen', () => {
  const place = { projectId: 'p', folder: '/work/shop', remote: '' };
  const cases: [Action, unknown][] = [
    [
      { op: 'open-file', path: 'src/cart.ts' },
      { pathname: '/file', params: { root: '/work/shop', path: 'src/cart.ts' } },
    ],
    [
      { op: 'open-file', path: '/work/api/readme.md' },
      { pathname: '/file', params: { root: '/work/api', path: 'readme.md' } },
    ],
    // The innermost folder: its own page can save it.
    [
      { op: 'open-file', path: '/work/shop/site/index.html' },
      { pathname: '/file', params: { root: '/work/shop/site', path: 'index.html' } },
    ],
    [
      { op: 'open-pull-request', repoPath: '/work/shop', number: 12 },
      { pathname: '/pulls/[number]', params: { ...place, number: '12' } },
    ],
    [
      { op: 'open-merge-request', repoPath: '/work/shop', iid: 3 },
      { pathname: '/gitlab/mr/[iid]', params: { ...place, iid: '3', title: '' } },
    ],
    [
      { op: 'open-issue', repoPath: '/work/shop', number: 7 },
      { pathname: '/issues/[number]', params: { ...place, number: '7' } },
    ],
    [
      { op: 'open-issue', repoPath: '/work/shop', number: 7, service: 'gitlab' },
      { pathname: '/gitlab/issue/[number]', params: { ...place, number: '7', title: '' } },
    ],
    [
      { op: 'open-run', repoPath: '/work/shop', runId: 81 },
      { pathname: '/actions/run/[id]', params: { ...place, id: '81' } },
    ],
    [
      { op: 'open-run', repoPath: '/work/shop', runId: 81, service: 'gitlab' },
      { pathname: '/gitlab/pipeline/[id]', params: { ...place, id: '81', title: '' } },
    ],
    [
      { op: 'open-deployments', repoPath: '/work/shop' },
      { pathname: '/actions/deployments', params: place },
    ],
    [
      { op: 'open-symbol', folder: '/work/shop', name: 'shop.cart.add' },
      { pathname: '/knowledge/symbol', params: { projectId: 'p', folder: '/work/shop', qn: 'shop.cart.add' } },
    ],
    [
      { op: 'open-schedule', id: 'n1' },
      { pathname: '/schedule', params: { projectId: 'p', id: 'n1' } },
    ],
    [
      { op: 'open-page', page: 'schedules' },
      { pathname: '/schedules', params: { projectId: 'p' } },
    ],
    [{ op: 'open-page', page: 'stats' }, '/(tabs)/stats'],
    [{ op: 'open-page', page: 'task-manager' }, '/(tabs)/processes'],
    [{ op: 'commit' }, { pathname: '/git', params: { projectId: 'p', title: 'Shop' } }],
    [
      { op: 'commit', repoPath: '/work/api' },
      { pathname: '/git', params: { projectId: 'p', title: 'Shop', folder: '/work/api' } },
    ],
    [{ op: 'open-agent-setup' }, { pathname: '/agent-setup', params: { id: 'p' } }],
    [{ op: 'new-session' }, { pathname: '/new', params: { target: 'p:p' } }],
    [{ op: 'pick-task' }, { pathname: '/tasks', params: { projectId: 'p' } }],
    [
      { op: 'write-file', name: 'memory.md' },
      { pathname: '/file', params: { root: '/work/shop', path: 'memory.md', isNew: '1' } },
    ],
    [
      { op: 'open-commit', vcs: 'git', repoPath: '/work/api', hash: 'abc' },
      { pathname: '/graph', params: { projectId: 'p', folder: '/work/api', commit: 'abc' } },
    ],
    [
      { op: 'open-commit', vcs: 'hg', repoPath: '/work/api', hash: 'abc' },
      { pathname: '/graph', params: { projectId: 'hg:p', folder: '/work/api', commit: 'abc' } },
    ],
    [
      { op: 'open-changes', vcs: 'git', repoPath: '/work/api' },
      { pathname: '/git', params: { projectId: 'p', folder: '/work/api' } },
    ],
    [
      { op: 'open-merged', repoPath: '/work/api', mainPath: '/work/api-main' },
      { pathname: '/worktrees/merged', params: { projectId: 'p', repo: '/work/api-main' } },
    ],
  ];

  it.each(cases)('%j', async (action, where) => {
    expect(await run(action)).toBe(true);
    expect(mockPush.mock.calls).toEqual([[where]]);
    expect(alerts.told).toEqual([]);
  });

  it('opens the notes pad in its own panel, and a link outside', async () => {
    await run({ op: 'write-file', name: 'note.md' });
    expect(mockOpenNote).toHaveBeenCalledWith('p');
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue();
    expect(await run({ op: 'open-url', url: 'https://example.com/a' })).toBe(true);
    expect(openURL).toHaveBeenCalledWith('https://example.com/a');
    for (const url of ['javascript:alert(1)', 'file:///etc/hosts', 'axiboard://pair']) expect(await run({ op: 'open-url', url })).toBe(false);
    expect(openURL).toHaveBeenCalledTimes(1);
    expect(alerts.texts().at(-1)).toBe('That did not work: This link cannot be opened.');
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('opens no file outside the folders of the project', async () => {
    for (const path of ['/etc/hosts', '/work/shopping/list.md', 'C:\\secrets.txt']) expect(await run({ op: 'open-file', path })).toBe(false);
    expect(mockPush).not.toHaveBeenCalled();
    expect(alerts.texts()[0]).toBe('That did not work: This file is not in a folder of the project.');
  });
});

describe('the remote a row was read from', () => {
  const part = (service: string, repoPath: string, remote?: string) => ({ key: repoPath, name: repoPath, service, repoPath, items: [], total: 0, readAt: 1, ...(remote && { remote }) });
  const remoteOf = () => (mockPush.mock.calls.at(-1)?.[0] as { params: { remote: string } }).params.remote;

  beforeEach(() =>
    shows({
      pulls: { parts: [part('github', '/work/api', 'fork'), part('github', '/work/shop', 'upstream'), part('gitlab', '/work/shop', 'lab')] },
      issues: { parts: [part('github', '/work/shop', 'other')] },
      runs: { parts: [part('github', '/work/shop')] },
      factory: { jobs: [{ id: 'j1', folder: '/work/shop', prNumber: 40 }] },
    }),
  );

  it('is kept by the page it opens, for its repository and its service', async () => {
    const cases: [Action, SourceName[], string][] = [
      [{ op: 'open-pull-request', repoPath: '/work/shop', number: 1 }, ['pulls'], 'upstream'],
      [{ op: 'open-pull-request', repoPath: '/work/api', number: 1 }, ['pulls'], 'fork'],
      [{ op: 'open-merge-request', repoPath: '/work/shop', iid: 1 }, ['pulls'], 'lab'],
      [{ op: 'open-deployments', repoPath: '/work/shop' }, ['pulls'], 'upstream'],
      // Its own widget's list, not that of another beside it.
      [{ op: 'open-issue', repoPath: '/work/shop', number: 1 }, ['issues'], 'other'],
      [{ op: 'open-issue', repoPath: '/work/shop', number: 1, service: 'gitlab' }, ['pulls'], 'lab'],
      // A computer that does not tell it, a repository that is not in the list, and a widget that reads none.
      [{ op: 'open-run', repoPath: '/work/shop', runId: 1 }, ['runs'], ''],
      [{ op: 'open-run', repoPath: '/work/gone', runId: 1 }, ['pulls'], ''],
      [{ op: 'open-pull-request', repoPath: '/work/shop', number: 1 }, ['plan'], ''],
    ];
    for (const [action, sources, remote] of cases) {
      await run(action, { sources });
      expect([action, remoteOf()]).toEqual([action, remote]);
    }
  });

  it('is origin for a pull request of the factory, whichever is chosen', async () => {
    await run({ op: 'open-pull-request', repoPath: '/work/shop', number: 40 }, { sources: ['factory', 'pulls'] });
    expect(remoteOf()).toBe('origin');
    await run({ op: 'open-pull-request', repoPath: '/work/shop', number: 41 }, { sources: ['factory', 'pulls'] });
    expect(remoteOf()).toBe('upstream');
    await run({ op: 'open-pull-request', repoPath: '/work/shop', number: 40 }, { sources: ['pulls'] });
    expect(remoteOf()).toBe('upstream');
  });
});

describe('what a widget opens in a tab', () => {
  it('opens the tab, and says which one the project does not have', async () => {
    const page = pageOf();
    await run({ op: 'open-tab', tab: 'todos' }, { page });
    await run({ op: 'turn-on', what: 'queue' }, { page });
    await run({ op: 'turn-on', what: 'factory' }, { page });
    expect(page.selectTab.mock.calls).toEqual([['todos'], ['queue'], ['factory']]);
    const few = pageOf({ tabs: ['overview', 'plan'] });
    expect(await run({ op: 'open-tab', tab: 'hg' }, { page: few })).toBe(false);
    expect(await run({ op: 'open-tab', tab: 'session' }, { page: few })).toBe(false);
    expect(alerts.texts()).toEqual(['That did not work: This project has no Mercurial tab.', 'That did not work: No session of this project is open here.']);
    expect(few.selectTab).not.toHaveBeenCalled();
    // Nothing was turned on.
    expect(computer.asked).toEqual([]);
  });

  it('opens a view of the Git tab on its repository, and of the Mercurial tab on its own', async () => {
    const page = pageOf();
    await run({ op: 'open-tab', tab: 'git', view: 'worktrees', repoPath: '/work/api' }, { page });
    expect(uiOf()).toMatchObject({ gitView: 'worktrees', gitRepo: '/work/api', gitRepos: ['/work/api'] });
    await run({ op: 'sign-in', service: 'github' }, { page });
    // The repository that was shown stays.
    expect(uiOf()).toMatchObject({ gitView: 'pulls', gitRepo: '/work/api' });
    await run({ op: 'sign-in', service: 'gitlab' }, { page });
    expect(uiOf().gitView).toBe('gitlab-mrs');
    await run({ op: 'open-changes', vcs: 'hg' }, { page });
    expect(uiOf('hg:p').gitView).toBe('history');
    expect(page.selectTab.mock.calls).toEqual([['git'], ['git'], ['git'], ['hg']]);
  });

  it('opens a folder of the Files tab, with what is open in the others kept', async () => {
    useProjectUiStore.getState().patch('p', { files: { root: '/work/shop', selected: { '/work/shop': 'a.md' } } });
    await run({ op: 'open-tab', tab: 'files', repoPath: '/work/api' });
    expect(uiOf().files).toEqual({ root: '/work/api', selected: { '/work/shop': 'a.md' } });
  });

  it('opens the settings at the activity, and the activity on a signal over the period it was counted in', async () => {
    useProjectUiStore.getState().patch('p', { scroll: { settings: 900, plan: 5 } });
    const page = pageOf();
    await run({ op: 'turn-on', what: 'activity' }, { page });
    expect(uiOf()).toMatchObject({ settingsPart: { part: 'activity' }, scroll: { settings: 0, plan: 5 } });
    await run({ op: 'open-signal', kind: 'repeated-command', subject: 'npm test' }, { page });
    expect(uiOf()).toMatchObject({ activityPeriod: '30', activityView: 'search', activitySignal: { kind: 'repeated-command', subject: 'npm test' } });
    expect(page.selectTab.mock.calls).toEqual([['settings'], ['activity']]);
  });

  it('opens the sessions as cards, on the group of a next step, and not in a window without them', async () => {
    const page = pageOf();
    await run({ op: 'open-sessions', step: 'working', withClosed: true }, { page });
    expect(page.selectTab).toHaveBeenCalledWith('session');
    expect(uiOf().sessionsMode).toBe('cards');
    const { group, includeClosed } = useViewPrefs.getState().project;
    expect(group.by).toBe('next');
    expect(group.collapsed).not.toContain('working');
    expect(group.collapsed.length).toBeGreaterThan(0);
    expect(includeClosed).toBe(true);
    const window = pageOf({ hasSessions: false });
    expect(await run({ op: 'open-sessions' }, { page: window })).toBe(false);
    expect(window.selectTab).not.toHaveBeenCalled();
    expect(alerts.texts()).toEqual(['That did not work: The sessions are in the main window.']);
  });
});

describe('a session', () => {
  it('opens when it is of the project or runs, and else says that it is gone and reads its widget again', async () => {
    const page = pageOf({ project: projectOf({ sessions: [session('s1')] }) });
    useConnection.setState({ live: { running: {} } });
    for (const id of ['s1', 's2', 'running']) expect(await run({ op: 'open-session', id }, { page })).toBe(true);
    expect(page.openSession.mock.calls).toEqual([['s1'], ['s2'], ['running']]);
    expect(await run({ op: 'open-session', id: 'old' }, { page, sources: ['waiting'] })).toBe(false);
    expect(alerts.texts()).toEqual(['That did not work: This session is no longer here.']);
    expect(forced()).toEqual(['p:waiting!']);
    // One in the archive is not gone.
    expect(await run({ op: 'open-session', id: 'old', title: 'Cart' }, { page, sources: ['waiting'] })).toBe(false);
    expect(alerts.texts().at(-1)).toContain('its conversation can be read on the computer');
    expect(forced()).toHaveLength(1);
    expect(page.openSession).toHaveBeenCalledTimes(3);
  });
});

describe('what the computer is asked before it opens', () => {
  const phases = [
    { id: 'f1', title: 'Cart', items: [{ id: 'i1', text: 'Add to the cart', done: false }], archivedAt: null },
    { id: 'f0', title: 'Old', items: [{ id: 'i0', text: 'Before', done: true }], archivedAt: '2026-01-01T00:00:00Z' },
  ];
  const todos = [
    { id: 'd1', text: 'Write the guide', done: false, archivedAt: null },
    { id: 'd0', text: 'Old one', done: true, archivedAt: '2026-01-01T00:00:00Z' },
  ];
  const plan = { store: 'db', plan: { phases, done: 0, total: 1, next: null }, todos };
  const file = { path: 'src/a.ts', oldPath: null, code: 'M', kind: 'modified' as const, side: 'staged' as const };
  const repositories = [
    { path: '/work/shop', github: true, gitlab: false },
    { path: '/work/api', github: true, gitlab: true },
    { path: '/work/none', github: false, gitlab: false },
  ];

  beforeEach(() => {
    computer.answers({
      'get-project-plan': () => plan,
      'get-factory-state': () => ({
        jobs: [
          { id: 'j1', stage: 'needs-info' },
          { id: 'j2', stage: 'needs-human', humanReason: 'spec-review' },
          { id: 'j3', stage: 'building' },
        ],
      }),
      'get-project-forges': () => ({ repositories }),
      'review-activity': () => ({ sessionId: 'review' }),
      'get-project-git-diff': () => ({ diff: '' }),
    });
  });

  it('shows a phase, one in the archive too, from the top of the tab', async () => {
    const page = pageOf();
    await run({ op: 'open-tab', tab: 'plan', view: 'f0' }, { page });
    expect(computer.callsOf('get-project-plan')).toEqual([['p']]);
    expect(uiOf()).toMatchObject({ planPhase: { id: 'f0' }, scroll: { plan: 0 } });
    expect(page.selectTab).toHaveBeenCalledWith('plan');
    expect(await run({ op: 'open-tab', tab: 'plan', view: 'gone' }, { page, sources: ['plan'] })).toBe(false);
    expect(alerts.texts()).toEqual(['That did not work: This phase is no longer in the plan.']);
    expect(forced()).toEqual(['p:plan!']);
  });

  it('starts a phase, an item or a todo with its own prompt, and none that is in the archive', async () => {
    const page = pageOf();
    await run({ op: 'start-plan-item', file: 'plan', id: 'f1' }, { page });
    await run({ op: 'start-plan-item', file: 'plan', id: 'i1' }, { page });
    await run({ op: 'start-plan-item', file: 'todos', id: 'd1' }, { page });
    expect(page.start.mock.calls.map(([{ title, planItem }, id]) => ({ title, planItem, id }))).toEqual([
      { title: 'Cart', planItem: { file: 'plan', itemText: 'Cart' }, id: 'f1' },
      { title: 'Add to the cart', planItem: { file: 'plan', itemText: 'Add to the cart' }, id: 'i1' },
      { title: 'Write the guide', planItem: { file: 'todos', itemText: 'Write the guide' }, id: 'd1' },
    ]);
    const [phase, item, todo] = page.start.mock.calls.map(([{ prompt }]) => prompt);
    expect(phase).toContain('Work on this phase');
    expect(item).toContain('from phase "Cart"');
    expect(todo).toContain('Work on this todo');
    for (const [from, id] of [
      ['plan', 'i0'],
      ['plan', 'f0'],
      ['plan', 'x'],
    ] as const)
      expect(await run({ op: 'start-plan-item', file: from, id }, { page })).toBe(false);
    expect(alerts.texts().at(-1)).toBe('That did not work: This item is no longer in the plan.');
    expect(await run({ op: 'start-plan-item', file: 'todos', id: 'd0' }, { page })).toBe(false);
    expect(alerts.texts().at(-1)).toBe('That did not work: This todo is no longer there.');
    expect(page.start).toHaveBeenCalledTimes(3);
  });

  it('shows a job: its panel, the box of its answer, its spec; and says what is over', async () => {
    useProjectUiStore.getState().patch('p', { scroll: { factory: 700 } });
    const page = pageOf();
    await run({ op: 'open-job', jobId: 'j3' }, { page });
    expect(useJobStore.getState()).toMatchObject({ views: { p: 'jobs' }, open: { p: 'j3' }, asked: { p: { jobId: 'j3' } } });
    expect(uiOf().scroll.factory).toBe(0);
    await run({ op: 'open-job', jobId: 'j1', at: 'answer' }, { page });
    expect(useJobStore.getState()).toMatchObject({ open: { p: null }, writing: { p: { job: { id: 'j1' }, mode: 'answer', owner: LIST, text: '' } } });
    await run({ op: 'open-job', jobId: 'j2', at: 'spec' }, { page });
    expect(useJobStore.getState().asked.p).toEqual({ jobId: 'j2', at: 'spec' });
    expect(page.selectTab.mock.calls).toEqual([['factory'], ['factory'], ['factory']]);

    for (const action of [{ jobId: 'gone' }, { jobId: 'j3', at: 'answer' }, { jobId: 'j1', at: 'spec' }] as const) expect(await run({ op: 'open-job', ...action }, { page, sources: ['factory'] })).toBe(false);
    expect(alerts.texts()).toEqual(['That did not work: This job is no longer there.', 'That did not work: This question is no longer open: it was answered, or the job went on.', 'That did not work: This spec no longer waits for your approval.']);
    expect(forced()).toEqual(['p:factory!', 'p:factory!', 'p:factory!']);
    // A computer that does not answer: the tab says it.
    computer.answers({
      'get-factory-state': () => {
        throw new Error('busy');
      },
    });
    expect(await run({ op: 'open-job', jobId: 'gone' }, { page })).toBe(true);
    expect(page.selectTab).toHaveBeenCalledTimes(4);
  });

  it('opens a new pull request in the only repository there is, and asks which one with more', async () => {
    const page = pageOf();
    await run({ op: 'new-pull-request', repoPath: '/work/shop' }, { page });
    expect(mockPush.mock.calls).toEqual([[{ pathname: '/pulls/new', params: { projectId: 'p', folder: '/work/shop' } }]]);
    expect(page.choose).not.toHaveBeenCalled();
    await run({ op: 'new-pull-request' }, { page });
    const [title, options] = page.choose.mock.calls[0] ?? [];
    expect(title).toBe('Open a pull request in');
    expect(options?.map(({ label }) => label)).toEqual(['shop · GitHub', 'api · GitHub', 'api · GitLab']);
    expect(mockPush).toHaveBeenCalledTimes(1);
    options?.[2]?.onPress();
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/gitlab/new-mr', params: { projectId: 'p', folder: '/work/api' } });
    expect(await run({ op: 'new-pull-request', repoPath: '/work/none' }, { page })).toBe(false);
    computer.answers({ 'get-project-forges': () => ({}) });
    expect(await run({ op: 'new-pull-request' }, { page })).toBe(false);
    expect(alerts.texts().at(-1)).toBe('That did not work: No repository of this project is on GitHub or on GitLab.');
  });

  it('opens a view of a service on a repository that is on it, where the one shown is not', async () => {
    const LOCAL = { path: '/work/notes', github: false, gitlab: false };
    const ON_GITLAB = { path: '/work/app', github: false, gitlab: true };
    const ON_GITHUB = { path: '/work/shop', github: true, gitlab: false };
    const all = [LOCAL, ON_GITLAB, ON_GITHUB];
    const opened = async (view: string, answer: unknown, gitRepo?: string) => {
      useProjectUiStore.setState({ byProject: {} });
      if (gitRepo) useProjectUiStore.getState().patch('p', { gitRepo, gitRepos: [gitRepo] });
      computer.answers({ 'get-project-forges': () => answer });
      expect(await run({ op: 'open-tab', tab: 'git', view })).toBe(true);
      expect(uiOf().gitView).toBe(view);
      return uiOf().gitRepo;
    };
    expect(await opened('pulls', { repositories: all }, LOCAL.path)).toBe(ON_GITHUB.path);
    expect(await opened('gitlab-mrs', { repositories: all })).toBe(ON_GITLAB.path);
    // The other service's own, where nothing is on this one.
    expect(await opened('actions', { repositories: [LOCAL, ON_GITLAB] })).toBe(ON_GITLAB.path);
    // The one the user left the tab on stays, and so does the tab when no repository has the view or nobody can say.
    expect(await opened('pulls', { repositories: [ON_GITHUB, { ...ON_GITHUB, path: '/work/api' }] }, '/work/api')).toBe('/work/api');
    expect(await opened('pulls', { repositories: [LOCAL] }, LOCAL.path)).toBe(LOCAL.path);
    expect(await opened('pulls', { error: 'It failed.' }, LOCAL.path)).toBe(LOCAL.path);
    // The views of git itself ask nobody.
    computer.asked = [];
    expect(await opened('worktrees', { repositories: all }, LOCAL.path)).toBe(LOCAL.path);
    expect(computer.callsOf('get-project-forges')).toEqual([]);
    // Nothing opens once the user went elsewhere.
    const page = pageOf();
    page.isInView.mockReturnValue(false);
    await run({ op: 'open-tab', tab: 'git', view: 'pulls' }, { page });
    expect(page.selectTab).not.toHaveBeenCalled();
    expect(alerts.texts()).toEqual([]);
  });

  it('opens what changed in a file, and says when it has no changes any more', async () => {
    const action = { op: 'open-changes', vcs: 'git', repoPath: '/work/api', file } satisfies Action;
    await run(action);
    expect(computer.callsOf('get-project-git-diff')).toEqual([['p', '/work/api', 'src/a.ts', 'staged']]);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/diff', params: { projectId: 'p', folder: '/work/api', path: 'src/a.ts', side: 'staged', code: 'M', status: 'modified' } });
    await run({ ...action, vcs: 'hg', file: { ...file, side: 'merge', oldPath: 'src/b.ts' } });
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/diff', params: expect.objectContaining({ projectId: 'hg:p', side: 'unstaged', oldPath: 'src/b.ts' }) });
    computer.answers({ 'get-project-git-diff': () => ({ error: 'File is not currently changed' }) });
    expect(await run(action, { sources: ['git'] })).toBe(false);
    expect(alerts.texts()).toEqual(['That did not work: This file has no changes any more.']);
    expect(forced()).toEqual(['p:git!']);
    // A new folder is not a file, and another error is for the screen to say.
    expect(await run({ ...action, file: { ...file, path: 'new/' } })).toBe(true);
    computer.answers({ 'get-project-git-diff': () => ({ error: 'Too large' }) });
    expect(await run(action)).toBe(true);
  });

  it('opens nothing over another screen when the user went elsewhere meanwhile', async () => {
    const actions: Action[] = [
      { op: 'open-tab', tab: 'plan', view: 'f1' },
      { op: 'start-plan-item', file: 'plan', id: 'i1' },
      { op: 'open-job', jobId: 'j1' },
      { op: 'new-pull-request' },
      { op: 'new-pull-request', repoPath: '/work/shop' },
      { op: 'open-changes', vcs: 'git', repoPath: '/work/api', file },
      { op: 'review-activity' },
      // Gone too: the message would be of what is not on screen.
      { op: 'open-tab', tab: 'plan', view: 'gone' },
      { op: 'open-job', jobId: 'gone' },
    ];
    for (const action of actions) {
      const page = pageOf({ isInView: () => false });
      const isDone = run(action, { page });
      if (action.op === 'review-activity') alerts.press('Start the review');
      expect([action, await isDone]).toEqual([action, true]);
      for (const what of [page.selectTab, page.openSession, page.start, page.choose]) expect(what).not.toHaveBeenCalled();
    }
    expect(mockPush).not.toHaveBeenCalled();
    expect(alerts.told).toHaveLength(1);
  });

  it('starts a review of the activity only after a yes, and opens its session', async () => {
    const page = pageOf();
    const first = run({ op: 'review-activity' }, { page });
    expect(alerts.buttons()).toEqual(['Cancel', 'Start the review']);
    alerts.press('Cancel');
    expect(await first).toBe(false);
    expect(computer.asked).toEqual([]);
    const second = run({ op: 'review-activity' }, { page });
    alerts.press('Start the review');
    expect(await second).toBe(true);
    expect(computer.callsOf('review-activity')).toEqual([['p']]);
    expect(page.openSession).toHaveBeenCalledWith('review');
  });
});
