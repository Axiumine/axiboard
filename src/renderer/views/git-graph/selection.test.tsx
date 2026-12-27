// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Branches dropdown against the graph under it: what each tick asks the
// main process for, and that ticks made while an earlier one is still being
// saved all count.
// Run: npx vitest run src/renderer/views/git-graph/selection.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { beforeEach, expect, test, vi } from 'vitest';
import { API, BRANCHES, REFS } from './golden-scenarios';
import { ROOT, openView } from './golden-drive';
import type { View } from './golden-drive';
import { golden } from '../../../../testing/git-graph/kit';
import { must } from '../../../../testing/must';
import { narrowed } from '../../../common/narrow';
import { fieldsIn, isList } from '../../../common/unknown-values';

const options = { skip: !!golden.missingDeps(), timeout: 60_000 };

beforeEach(() => {
  vi.resetModules();
});

async function settle(view: View): Promise<void> {
  for (let i = 0; i < 4; i++) await view.settle();
}

async function withView(scenario: string, fn: (view: View) => Promise<void>): Promise<void> {
  const view = await openView(golden, scenario);
  try {
    await settle(view);
    await fn(view);
  } finally {
    if (view.unmount) await view.unmount();
    view.close();
  }
}

/** The main process's side of the repositories' settings: stored as they come, answered when `answer` is called, in the order they were asked for. */
function slowSettings(view: View): { answer(): Promise<void> } {
  const stored = new Map<string, Record<string, unknown>>();
  const waiting: (() => void)[] = [];
  const later = (repo: string, patch: Record<string, unknown>) => {
    stored.set(repo, { trustedExternalConfig: true, ...stored.get(repo), ...patch });
    const config = { ...stored.get(repo) };
    return new Promise((resolve) => {
      waiting.push(() => resolve({ ok: true, config }));
    });
  };
  view.fake.setResult('setGitGraphRepoConfig', (_project: string, repo: string, patch: Record<string, unknown>) => later(repo, patch));
  view.fake.setResult('getGitGraphRepoConfig', (_project: string, repo: string) => later(repo, {}));
  return {
    answer: async () => {
      waiting.shift()?.();
      await settle(view);
    },
  };
}

/** The dropdown's boxes, or those of one repository's section. */
const boxes = (view: View, repo?: string) => [...view.document.querySelectorAll<HTMLInputElement>(`${ROOT} .gg-branches-list input`)].filter((el) => !repo || el.dataset.repo === repo);
const box = (view: View, name: string, repo?: string) => must(boxes(view, repo).find((el) => el.dataset.name === name));
const names = (view: View, repo?: string) => boxes(view, repo).map((el) => String(el.dataset.name));
/** What the graph was last asked to show. */
const lastQuery = (view: View) =>
  view.fake
    .take()
    .filter((call) => call.method === 'getProjectGitGraph')
    .at(-1)?.args[2];

test('ticks made while the first one is being saved all count', options, () =>
  withView('branches-menu', async (view) => {
    await view.click('#gg-branches-btn');
    await settle(view);
    const [first = '', second = '', third = '', ...rest] = names(view);
    const settings = slowSettings(view);
    await view.click(box(view, first));
    await view.click(box(view, second));
    // The first save answers now, with the selection as it was before the second tick.
    await settings.answer();
    expect(box(view, second).checked).toBe(false);
    await view.click(box(view, third));
    await settle(view);
    expect(new Set(narrowed(fieldsIn(lastQuery(view)).branches, isList, 'branches asked for'))).toEqual(new Set(rest));
    for (let i = 0; i < 12; i++) await settings.answer();
    await view.click('#gg-refresh-btn');
    await settle(view);
    expect(new Set(narrowed(fieldsIn(lastQuery(view)).branches, isList, 'branches asked for'))).toEqual(new Set(rest));
    expect([first, second, third].map((name) => box(view, name).checked)).toEqual([false, false, false]);
  }),
);

test('so do those of another repository of a History of several', options, () =>
  withView('multi', async (view) => {
    await view.click('#gg-branches-btn');
    await settle(view);
    const [first = '', second = '', ...rest] = names(view, API);
    const settings = slowSettings(view);
    await view.click(box(view, first, API));
    await view.click(box(view, second, API));
    await settings.answer();
    await view.click('#gg-refresh-btn');
    await settle(view);
    const query = view.fake
      .take()
      .filter((call) => call.method === 'getProjectGitGraph' && call.args[1] === API)
      .at(-1)?.args[2];
    expect(fieldsIn(query).branches).toEqual(rest);
  }),
);

test('Select All of the tags names them when no branch is selected, and follows the branches otherwise', options, () =>
  withView('branches-menu', async (view) => {
    await view.click('#gg-branches-btn');
    await view.click('.gg-branches-tab[data-tab="tags"]');
    await settle(view);
    const tags = names(view);
    expect(tags.length).toBeGreaterThan(0);
    await view.click('.gg-branches-actions [data-act="all"]');
    await settle(view);
    expect(fieldsIn(lastQuery(view)).tags).toBe('all');
    await view.click('.gg-branches-tab[data-tab="branches"]');
    await view.click('.gg-branches-actions [data-act="none"]');
    await settle(view);
    expect(lastQuery(view)).toMatchObject({ branches: [], tags: 'all' });
    await view.click('.gg-branches-tab[data-tab="tags"]');
    await view.click('.gg-branches-actions [data-act="all"]');
    await settle(view);
    expect(lastQuery(view)).toMatchObject({ branches: [], tags });
  }),
);

for (const scenario of ['branches-menu', 'multi']) {
  test(`a selection that reaches no commit says so (${scenario})`, options, () =>
    withView(scenario, async (view) => {
      view.fake.setResult('getProjectGitGraph', () => Promise.resolve({ ok: true, commits: [], refs: REFS(BRANCHES), stashes: [], uncommitted: null, hasMore: false }));
      await view.click('#gg-branches-btn');
      await view.click('.gg-branches-actions [data-act="none"]');
      await settle(view);
      expect(view.document.querySelector(`${ROOT} .gg-tbody .gg-empty-row`)?.textContent).toBe('No commits in the selected branches and tags.');
    }),
  );
}
