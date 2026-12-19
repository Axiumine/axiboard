// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, test } from 'vitest';
import { forgetWantedJob, wantJob, wantedJob } from './pending-job';

test('a job wanted for a project stays until the tab forgets it, and is kept apart for each project', () => {
  expect(wantedJob('p1')).toBeNull();
  wantJob('p1', 'job-1');
  wantJob('p2', 'job-2');
  expect(wantedJob('p1')).toBe('job-1');
  expect(wantedJob('p1')).toBe('job-1');
  forgetWantedJob('p1');
  expect(wantedJob('p1')).toBeNull();
  expect(wantedJob('p2')).toBe('job-2');
  forgetWantedJob('p2');
});
