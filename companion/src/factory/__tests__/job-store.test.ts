// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it } from '@jest/globals';

import type { Form } from '@axiboard/shared/factory-settings-draft';
import { useJobStore } from '../job-store';

beforeEach(() => useJobStore.setState({ open: {}, forms: {}, views: {} }));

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

describe('what the Factory tab keeps when the computer is lost for a while', () => {
  it('keeps the settings form being edited, for each project, until it is saved or dropped (null)', () => {
    const form = { marker: 'edit' } as unknown as Form;
    useJobStore.getState().edit('p1', form);
    expect(useJobStore.getState().forms).toEqual({ p1: form });
    useJobStore.getState().edit('p1', null);
    expect(useJobStore.getState().forms).toEqual({ p1: null });
  });

  it('keeps the view of the bar for each project', () => {
    useJobStore.getState().view('p1', 'settings');
    useJobStore.getState().view('p2', 'timeline');
    expect(useJobStore.getState().views).toEqual({ p1: 'settings', p2: 'timeline' });
  });
});
