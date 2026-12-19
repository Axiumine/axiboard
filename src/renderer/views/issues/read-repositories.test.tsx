// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// readRepositories: the repositories are read when there are none, or when the folders are not the ones read.
// Run: npx vitest run src/renderer/views/issues/read-repositories.test.tsx
import { describe, expect, test, vi } from 'vitest';
import { readRepositories } from './read-repositories';

const project = { id: 'p1' };
const repo = (path: string) => ({ path });

function source(paths: string[]) {
  return { repoPaths: vi.fn(() => paths), loadRepositories: vi.fn(async () => {}) };
}

describe('readRepositories', () => {
  test('reads them when none were read, without asking for the folders', async () => {
    const deps = source(['/a']);
    const state = { repositories: null };
    await readRepositories(deps, project, state);
    expect(deps.loadRepositories).toHaveBeenCalledWith(project, state);
    expect(deps.repoPaths).not.toHaveBeenCalled();
  });

  test('leaves them when they are those of the folders, in any order', async () => {
    const deps = source(['/b', '/a']);
    await readRepositories(deps, project, { repositories: [repo('/a'), repo('/b')] });
    expect(deps.repoPaths).toHaveBeenCalledWith(project);
    expect(deps.loadRepositories).not.toHaveBeenCalled();
  });

  test('reads them again when a folder came or went, or the count is the same but a folder is another', async () => {
    for (const paths of [['/a', '/b', '/c'], ['/a'], ['/a', '/c']]) {
      const deps = source(paths);
      const state = { repositories: [repo('/a'), repo('/b')] };
      await readRepositories(deps, project, state);
      expect(deps.loadRepositories).toHaveBeenCalledWith(project, state);
    }
  });
});
