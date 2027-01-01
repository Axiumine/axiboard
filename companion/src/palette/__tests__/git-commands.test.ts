// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, expect, it, jest } from '@jest/globals';

import { fileCommands } from '../file-commands';
import { gitCommands } from '../git-commands';

const mockRequest = jest.fn<(method: string, params: unknown[]) => Promise<unknown>>();
const mockPatch = jest.fn<(id: string, patch: object) => void>();
jest.mock('@/store/connection', () => ({ request: (method: string, params: unknown[]) => mockRequest(method, params) }));
jest.mock('@/projects/ui-store', () => ({ useProjectUiStore: { getState: () => ({ patch: (id: string, patch: object) => mockPatch(id, patch) }) } }));
jest.mock('@/git/stage-requests', () => ({ pullBranch: async () => null, refreshRepo: async () => {} }));
jest.mock('@/remote/query', () => ({ queryClient: {} }));
jest.mock('expo-router', () => ({ router: { push: () => {} } }));

const select = jest.fn<(tab: 'git') => void>();
const commands = () => gitCommands({ id: 'p', select });
const named = (label: string) => commands().find((c) => c.label === label);

beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockImplementation(async (method) =>
    method === 'get-project-git-info'
      ? { repositories: [{ path: '/w/shop', branch: 'main' }] }
      : method === 'list-worktree-branches'
        ? {
            local: [
              { name: 'main', head: 'a1', upstream: '' },
              { name: 'fix', head: 'b2', upstream: '' },
            ],
          }
        : {},
  );
});

it('goes to a view of the Git tab of the project in front', () => {
  named('Git: GH Issues')?.run();
  expect(mockPatch).toHaveBeenCalledWith('p', { gitView: 'issues' });
  expect(select).toHaveBeenCalledWith('git');
});

it('asks which repository, then which branch, and checks it out', async () => {
  const repos = await named('Git: Switch branch…')?.choices?.();
  expect(repos?.map((r) => r.label)).toEqual(['shop']);
  const branches = await repos?.[0]?.choices?.();
  expect(branches?.map((b) => b.label)).toEqual(['fix']);
  branches?.[0]?.run();
  await Promise.resolve();
  expect(mockRequest).toHaveBeenLastCalledWith('run-git-graph-action', ['p', '/w/shop', 'checkoutBranchImmediate', { name: 'fix' }]);
});

it('fetches the chosen repository', async () => {
  const [repo] = (await named('Git: Fetch')?.choices?.()) ?? [];
  repo?.run();
  await Promise.resolve();
  expect(mockRequest).toHaveBeenLastCalledWith('run-git-graph-action', ['p', '/w/shop', 'fetchAllRemotes', { prune: false, pruneTags: false }]);
});

it('offers of the editor only what means something now, the open file named', () => {
  expect(fileCommands('a.ts', { find: () => {}, save: undefined }).map((c) => c.label)).toEqual(['Find in file: a.ts']);
});
