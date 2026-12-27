// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the component tests of GitLab's views share: a faked window.api, the seam the page fills (pageDeps), the
// statuses main can answer, and a flush that lets the controller's reads finish.
import { act } from '@testing-library/react';
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { resetGitlabTabStates } from '../src/renderer/views/gitlab/model';
import type { GitlabStatus, GitlabTarget } from '../src/renderer/views/gitlab/model';
import { pageDeps } from '../src/renderer/views/gitlab/page-deps';
import type { GitlabRepository } from '../src/renderer/views/gitlab/page-deps';

export const PROJECT = { id: 'p1' };
export const PATH = '/code/widgets';

export const target = (extra: Partial<GitlabTarget> = {}): GitlabTarget => ({
  remote: 'origin',
  host: 'gitlab.com',
  path: 'acme/widgets',
  remotes: [{ name: 'origin', host: 'gitlab.com', slug: 'acme/widgets' }],
  ...extra,
});

export const ready = (extra: Partial<GitlabTarget> = {}): GitlabStatus => ({ state: 'ready', target: target(extra), hosts: [] });

const untouched = { ...pageDeps };

export interface World {
  api: { getGitlabStatus: Mock<(...args: unknown[]) => Promise<unknown>> };
  repositories: GitlabRepository[];
}

/** A fake window.api and a filled pageDeps: call it in beforeEach, and tearDownWorld in afterEach. */
export function setUpWorld(status: unknown = ready()): World {
  resetGitlabTabStates();
  localStorage.clear();
  const world: World = { api: { getGitlabStatus: vi.fn(() => Promise.resolve(status)) }, repositories: [{ path: PATH }] };
  Object.assign(window, { api: world.api });
  Object.assign(pageDeps, {
    repoPaths: () => world.repositories.map((repo) => repo.path),
    loadRepositories: (_project: unknown, holder: { repositories: GitlabRepository[] | null }) => {
      holder.repositories = [...world.repositories];
      return Promise.resolve();
    },
    openHere: vi.fn(),
  });
  return world;
}

export function tearDownWorld(): void {
  Object.assign(pageDeps, untouched);
  Reflect.deleteProperty(window, 'api');
  resetGitlabTabStates();
  localStorage.clear();
}

/** Let the reads the controller started finish, and the tree follow. */
export async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
