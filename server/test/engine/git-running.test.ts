// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git actions the windows run, kept while they run (git-running.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGitRuns, type GitRuns } from '../../src/engine/git-running';
import type { RawCalls } from '../../src/engine/link';

interface Held {
  readonly resolve: (answer: unknown) => void;
  readonly reject: (error: unknown) => void;
}

/** A window whose calls answer when the test says. */
function windowOf(runs: GitRuns) {
  const held: Held[] = [];
  const told: unknown[] = [];
  const call = (): Promise<unknown> => new Promise((resolve, reject) => held.push({ resolve, reject }));
  const raw: RawCalls = { request: call, computer: call, methods: () => ['get-projects'] };
  const opened = runs.window(raw, (_event, args) => told.push(...(args.length ? args : ['changed'])));
  return { ...opened, held, told };
}

const ended = (error: string, mine: boolean, actionId = 'commitStaged') => ({ id: 'p', folder: '/w', actionId, error, mine });

test('an action is listed while it runs, with its last lines, and its end is told to every window', async () => {
  const runs = createGitRuns();
  const first = windowOf(runs);
  const other = windowOf(runs);
  const answer = first.raw.request('commit-project-git-staged', ['p', '/w', 'message', 'main']);
  assert.deepEqual(runs.list(), [{ id: 'p', folder: '/w', actionId: 'commitStaged', lines: [] }]);
  const told = { folderPath: '/w', actionId: 'commitStaged' };
  for (let line = 1; line <= 10; line += 1) runs.hear('git-graph-action-progress', [{ ...told, text: `line ${line}` }]);
  runs.hear('git-graph-action-progress', [{ ...told, folderPath: '/elsewhere', text: 'other folder' }]);
  runs.hear('git-graph-action-progress', [{ ...told, actionId: 'pushBranch', text: 'other action' }]);
  runs.hear('git-graph-action-progress', []);
  runs.hear('git-graph-repo-changed', [told]);
  assert.deepEqual(runs.list()[0]?.lines, ['line 3', 'line 4', 'line 5', 'line 6', 'line 7', 'line 8', 'line 9', 'line 10']);
  first.held[0]?.resolve({ ok: true });
  assert.deepEqual(await answer, { ok: true });
  assert.deepEqual(runs.list(), []);
  assert.deepEqual(
    [first.told, other.told],
    [
      ['changed', ended('', true)],
      ['changed', ended('', false)],
    ],
  );
});

test('why an action did not go through is told, as an answer or as an error', async () => {
  const runs = createGitRuns();
  const one = windowOf(runs);
  const refused = one.raw.computer('run-git-graph-action', ['p', '/w', 'resetFileToRevision', {}]);
  one.held[0]?.resolve({ error: 'no such commit' });
  await refused;
  for (const [thrown, said] of [
    [new Error('lost'), 'lost'],
    ['a text', 'a text'],
  ] as const) {
    const failed = one.raw.request('pull-project-git-branch', ['p', '/w', 'main']);
    one.held.at(-1)?.reject(thrown);
    await assert.rejects(failed);
    assert.deepEqual(one.told.at(-1), ended(said, true, 'pullCurrentBranch'));
  }
  assert.deepEqual(one.told[1], ended('no such commit', true, 'resetFileToRevision'));
  const silent = one.raw.request('commit-project-git-staged', ['p', '/w', 'm', 'main']);
  one.held.at(-1)?.resolve(undefined);
  await silent;
  assert.deepEqual(one.told.at(-1), ended('', true));
});

test('other calls pass through, the running ones are asked as a call, and a window that left hears nothing', async () => {
  const runs = createGitRuns();
  const one = windowOf(runs);
  const plain = one.raw.request('get-projects', []);
  one.held[0]?.resolve([]);
  assert.deepEqual(await plain, []);
  assert.deepEqual([one.told, await one.raw.computer('server-git-running', []), one.raw.methods()], [[], [], ['get-projects']]);
  one.leave();
  const later = one.raw.request('commit-project-git-staged', ['p', '/w', 'm', 'main']);
  one.held.at(-1)?.resolve({ ok: true });
  await later;
  assert.deepEqual(one.told, []);
});
