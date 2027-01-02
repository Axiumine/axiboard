// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { PROJECT_TABS, shownTab, vcsTabShown } from '@/projects/tabs';
import { startInWorktree } from '@/worktrees/queries';
import { pushAction, rowActions } from '../actions';
import { changeMenu } from '../change-menu';
import { buildLayoutInput } from '../history';
import type { Change } from '../model';
import { stagingSections } from '../staging';
import { mercurialProject, plainProjectId, useProjectVcs, vcsOf, vcsTabs, type VcsTabs } from '../vcs';
import { eachInTurn, startValues } from '@axiboard/shared/git-graph-form';

const mockRequest = jest.fn<(method: string, params?: unknown[]) => Promise<unknown>>();
let mockSupported = true;
const mockListeners = new Set<(event: string) => void>();
jest.mock('@/store/connection', () => ({
  request: (method: string, params?: unknown[]) => mockRequest(method, params),
  useCapability: () => mockSupported,
  useConnection: Object.assign((pick: (s: unknown) => unknown) => pick({ status: { state: 'online' } }), { getState: () => ({ refreshLive: async () => {} }) }),
  onDesktopEvent: (listener: (event: string) => void) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  },
}));
jest.mock('@/remote/query', () => ({ queryClient: {} }));
jest.mock('@/projects/queries', () => ({ act: jest.fn() }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const mounted: ReturnType<typeof createRoot>[] = [];
const clients: QueryClient[] = [];
let seen: VcsTabs | null = null;

function Probe({ onAnswer }: { onAnswer: (vcs: VcsTabs) => void }) {
  onAnswer(useProjectVcs('p1'));
  return null;
}

/** The hook as a page of the project p1 has it, once the computer's answer (if asked) is in. */
async function probe(): Promise<void> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  clients.push(client);
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(
      <QueryClientProvider client={client}>
        <Probe
          onAnswer={(vcs) => {
            seen = vcs;
          }}
        />
      </QueryClientProvider>,
    );
  });
  await settle();
}

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

beforeEach(() => {
  mockRequest.mockReset();
  mockSupported = true;
  seen = null;
});

afterEach(async () => {
  await act(async () => {
    for (const renderer of mounted.splice(0)) renderer.unmount();
  });
  for (const client of clients.splice(0)) client.clear();
});

describe('which of Git and Mercurial a project has', () => {
  it('is what the computer says, and Git alone when it cannot say', () => {
    expect(vcsTabs({ ok: true, git: true, hg: true })).toEqual({ git: true, hg: true });
    expect(vcsTabs({ ok: true, git: false, hg: true })).toEqual({ git: false, hg: true });
    expect(vcsTabs({ ok: true, git: false, hg: false })).toEqual({ git: false, hg: false });
    expect(vcsTabs({ error: 'no' })).toEqual({ git: true, hg: false });
    expect(vcsTabs(undefined)).toEqual({ git: true, hg: false });
  });

  it('is asked of the computer, and again when the folders of its projects change', async () => {
    mockRequest.mockResolvedValue({ ok: true, git: false, hg: true });
    await probe();
    expect(mockRequest).toHaveBeenCalledWith('get-project-vcs', ['p1']);
    expect(seen).toEqual({ git: false, hg: true });
    mockRequest.mockResolvedValue({ ok: true, git: true, hg: true });
    await act(async () => {
      for (const listener of mockListeners) listener('sessions-changed');
    });
    await settle();
    expect(mockRequest).toHaveBeenCalledTimes(1);
    await act(async () => {
      for (const listener of mockListeners) listener('projects-changed');
    });
    await settle();
    expect(seen).toEqual({ git: true, hg: true });
  });

  it('is Git, as before, on a computer from before get-project-vcs, which is not asked', async () => {
    mockSupported = false;
    await probe();
    expect(seen).toEqual({ git: true, hg: false });
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('is told apart by the project id the Mercurial screen asks with', () => {
    const scoped = mercurialProject({ id: 'p1', name: 'Demo' });
    expect(scoped).toEqual({ id: 'hg:p1', name: 'Demo' });
    expect([vcsOf(scoped.id), vcsOf('p1')]).toEqual(['hg', 'git']);
    expect([plainProjectId(scoped.id), plainProjectId('p1')]).toEqual(['p1', 'p1']);
  });
});

describe('the tabs of a project', () => {
  const tabsOf = (vcs: VcsTabs) => PROJECT_TABS.filter(({ key }) => vcsTabShown(key, vcs));

  it('have Git and Mercurial each only with a repository of theirs', () => {
    const keys = (vcs: VcsTabs) =>
      tabsOf(vcs)
        .map(({ key }) => key)
        .filter((key) => key === 'git' || key === 'hg' || key === 'files');
    expect(keys({ git: true, hg: false })).toEqual(['files', 'git']);
    expect(keys({ git: false, hg: true })).toEqual(['files', 'hg']);
    expect(keys({ git: true, hg: true })).toEqual(['files', 'git', 'hg']);
    expect(keys({ git: false, hg: false })).toEqual(['files']);
  });

  it('open the other of the two in place of the one the project no longer has', () => {
    expect(shownTab(tabsOf({ git: false, hg: true }), 'git')).toBe('hg');
    expect(shownTab(tabsOf({ git: true, hg: false }), 'hg')).toBe('git');
    expect(shownTab(tabsOf({ git: true, hg: true }), 'hg')).toBe('hg');
    expect(shownTab(tabsOf({ git: false, hg: false }), 'git')).toBe('overview');
  });
});

describe('on a Mercurial repository', () => {
  const row = (extra = {}) => ({ hash: 'abc1234def', shortHash: 'abc1234', parents: ['p1'], kind: 'commit' as const, subject: 'Fix login', ...extra });

  it('pushes to the path named default, with no upstream to set', () => {
    expect(pushAction('feature', null, ['mirror', 'default'], true)).toEqual({ label: 'Push feature to default', actionId: 'pushBranch', params: { branch: 'feature', remotes: ['default'], setUpstream: false, force: 'none' } });
    expect(pushAction('feature', null, ['mirror'], true)?.label).toBe('Push feature to mirror');
    expect(pushAction('feature', null, [], true)).toBeNull();
    const actions = rowActions(row({ refs: { heads: ['feature'], remotes: [], tags: [] } }), { currentBranch: 'default', remotes: ['default'], hg: true });
    const push = actions.find((action) => action.label === 'Push feature…')?.form;
    expect(push && startValues(push)).toEqual({ remotes: ['default'], force: 'none' });
  });

  it('asks a shelve by its name, which its history row keeps', async () => {
    const base = { hash: 'c1', shortHash: 'c1', parents: [], authorName: 'Alex', authorEmail: '', authorDate: '2026-11-01T08:00:00Z', commitDate: '2026-11-01T08:00:00Z', subject: 'First' };
    const [shelf] = buildLayoutInput([base], [{ hash: 'f00', index: 0, ref: 'default-01', message: 'WIP', date: '2026-11-01T11:00:00Z', baseCommitHash: 'c1' }], null, 'c1');
    expect(shelf.stashRef).toBe('default-01');
    const actions = rowActions(shelf, { currentBranch: 'default', remotes: [], hg: true });
    expect(actions.map((action) => action.label)).toEqual(['Unshelve and Keep…', 'Unshelve…', 'New branch from Shelve…', 'Delete Shelve…']);
    const run = jest.fn(async (_actionId: string, _params: Record<string, unknown>) => ({ ok: true }));
    for (const { form } of actions) await form?.run({ ...startValues(form), name: 'x' }, { run, runEach: eachInTurn(run), confirm: async () => true });
    expect(run).toHaveBeenCalledTimes(4);
    for (const [, params] of run.mock.calls) expect(params).toMatchObject({ stashRef: 'default-01', stashHash: 'f00' });
  });

  it('offers .hgignore in the menu of a changed file, but not to .hgignore itself', () => {
    const change = (path: string, code: string): Change => ({ path, code, indexStatus: code[0], worktreeStatus: code[1], status: code === '??' ? 'untracked' : 'modified', staged: false });
    const all = [change('a.py', ' M'), change('build/', '??'), change('.hgignore', ' M')];
    const [changes] = stagingSections(all).filter((section) => section.key === 'changes');
    const labels = (path: string) => changeMenu(changes, { path, dir: false }, all, { stage: false, discard: false, ignore: true, hg: true }).map((entry) => entry.label);
    expect(labels('a.py')).toEqual(['Add to .hgignore and Remove from Mercurial…']);
    expect(labels('build/')).toEqual(['Add Folder to .hgignore']);
    expect(labels('.hgignore')).toEqual([]);
  });

  it("starts a session in a worktree as the project's own", async () => {
    mockRequest.mockResolvedValue({ sessionId: 's1' });
    const open = jest.fn();
    await startInWorktree('hg:p1', '/code/app-fix', 'terminal', open);
    expect(mockRequest).toHaveBeenCalledWith('launch-session', [{ mode: 'new', projectPath: '/code/app-fix', projectId: 'p1', runtime: 'terminal' }]);
    expect(open).toHaveBeenCalledWith('s1');
  });
});
