// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Actions tab keeps beside its readings (`data.extra`): which keys are a run's, and a run found by its id among
// the runs read for the page and the ones the run pages keep.
import { describe, expect, test } from 'vitest';
import { findRun, isRunKey, kept } from './kept';
import { actEntry, actRepoData } from './tab/controller';
import type { Run, RunsAnswer } from './tab/types';

const run = (id: number): Run => ({ id, number: id, title: `Run ${id}`, workflow: 'CI', event: 'push', status: 'completed', conclusion: 'success', url: `https://example.test/run/${id}` });

describe('the keys', () => {
  test('a run\'s entry is kept under run:, and the others under their own names', () => {
    expect([isRunKey('run:7@'), isRunKey('job:3'), isRunKey('manage'), isRunKey('run-token')]).toEqual([true, false, false, false]);
  });

  test('what is kept under a key is read back as it was put', () => {
    const extra = new Map<string, unknown>([['run-token', 4]]);
    expect(kept(extra, 'run-token')).toBe(4);
    expect(kept(extra, 'manage')).toBeUndefined();
  });
});

describe('a run found by its id', () => {
  test('is none when nothing holds it, and one of the runs read for the page when one does', () => {
    const data = actRepoData();
    expect(findRun(data, '7')).toBeNull();
    const entry = actEntry<RunsAnswer>();
    entry.data = { total: 2, runs: [run(6), run(7)] };
    data.runs.set('page-1', entry);
    expect(findRun(data, '7')).toEqual(run(7));
    expect(findRun(data, undefined)).toBeNull();
  });

  test('is one the run pages keep, and the other things kept are passed over', () => {
    const data = actRepoData();
    data.extra.set('manage', { not: 'a run' });
    data.extra.set('job:3', { data: { job: { id: 3 } } });
    data.extra.set('run-token', 2);
    data.extra.set('run:8@', { data: { run: run(8) } });
    data.extra.set('run:9@', { data: null });
    expect(findRun(data, '8')).toEqual(run(8));
    expect(findRun(data, '9')).toBeNull();
    expect(findRun(data, '3')).toBeNull();
  });
});
