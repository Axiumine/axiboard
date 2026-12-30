// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The golden harness's renderGitChanges (render.tsx): the page it loads, the answers it gives by default and
// the ones a scenario puts over them.
// Run: npx vitest run src/renderer/views/git-changes/render.coverage.test.tsx
import { expect, test } from 'vitest';
import { renderGitChanges } from './render';
import { unchecked } from '../../../../testing/stand-in';
import { wireGitChanges } from '../../app/wire/git-changes';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireProjects } from '../../app/wire/projects';

wireProjectPage();
wireProjects();

wireGitChanges();

type View = Record<string, unknown>;

interface LoadOptions {
  page: string;
  time: number;
  onScriptError: string;
  results: Record<'remoteAccessStatus' | 'getProjectTree' | 'getProjects', () => Promise<unknown>>;
}

test('the page loads with the default answers, and a scenario answers over them', async () => {
  let loaded: LoadOptions | undefined;
  const golden = {
    loadLegacy: (opts: object): Promise<View> => {
      loaded = unchecked<LoadOptions>(opts);
      return Promise.resolve({ loaded: true });
    },
    renderReact: (_element: unknown, opts: object): Promise<View> => Promise.resolve({ rendered: opts }),
  };
  const view = await renderGitChanges(golden, { results: { getProjects: () => Promise.resolve(['mine']) }, time: 42 });

  expect(view).toEqual({ rendered: { env: { loaded: true } } });
  expect(loaded).toMatchObject({ page: 'index', time: 42, onScriptError: 'collect' });
  const results = unchecked<LoadOptions>(loaded).results;
  expect(await results.remoteAccessStatus()).toEqual({ enabled: false, running: false, port: null, error: null, clients: [], paired: 0 });
  expect(await results.getProjectTree()).toEqual([]);
  expect(await results.getProjects()).toEqual(['mine']);
});

test('with no answer of its own a scenario gets no projects', async () => {
  let results = unchecked<LoadOptions['results']>({});
  const golden = {
    loadLegacy: (opts: object) => {
      results = unchecked<LoadOptions>(opts).results;
      return Promise.resolve({});
    },
    renderReact: () => Promise.resolve({}),
  };
  await renderGitChanges(golden, { results: {}, time: 0 });
  expect(await results.getProjects()).toEqual([]);
});
