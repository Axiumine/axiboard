// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it } from '@jest/globals';

import { useJobStore } from '../job-store';

beforeEach(() => useJobStore.setState({ open: {} }));

describe('the job open in a project\'s Factory tab', () => {
  it('keeps one job for each project, and closes it with null', () => {
    useJobStore.getState().show('p1', 'job-1');
    useJobStore.getState().show('p2', 'job-2');
    expect(useJobStore.getState().open).toEqual({ p1: 'job-1', p2: 'job-2' });
    useJobStore.getState().show('p1', null);
    expect(useJobStore.getState().open).toEqual({ p1: null, p2: 'job-2' });
  });

  it('leaves the store as it is when the job is already the open one', () => {
    useJobStore.getState().show('p1', 'job-1');
    const before = useJobStore.getState().open;
    useJobStore.getState().show('p1', 'job-1');
    expect(useJobStore.getState().open).toBe(before);
  });
});
