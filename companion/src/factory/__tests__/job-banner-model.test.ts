// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { bannerOf } from '../job-banner-model';
import { makeJob, makeState } from '../testing/jobs';

const made = (over = {}) => makeJob({ id: 'j1', stage: 'pr-ready', prNumber: 4, prUrl: 'https://github.com/o/r/pull/4', folder: '/work/app', hasWorktree: true, ...over });

describe('the banner over a pull request', () => {
  it("is for a pull request the factory made, in the same repository, with the desktop's words and buttons", () => {
    const banner = bannerOf(makeState({ jobs: [made()] }), '/work/app', { number: 4 });
    expect(banner?.text).toBe('Made by the factory for Add the thing');
    expect(banner?.job.id).toBe('j1');
    expect(banner?.buttons).toEqual([
      { key: 'open', label: 'Open the job', mode: null },
      { key: 'feedback', label: 'Send feedback', mode: 'feedback' },
      { key: 'reject', label: 'Reject', mode: 'reject' },
    ]);
  });

  it('finds the job by the address of its pull request when the folder is not the one the phone has', () => {
    expect(bannerOf(makeState({ jobs: [made()] }), '/elsewhere', { number: 4, url: 'https://github.com/o/r/pull/4' })?.job.id).toBe('j1');
  });

  it('offers no feedback without a worktree, and no reject once the job is over', () => {
    expect(bannerOf(makeState({ jobs: [made({ hasWorktree: false })] }), '/work/app', { number: 4 })?.buttons.map((button) => button.key)).toEqual(['open', 'reject']);
    expect(bannerOf(makeState({ jobs: [made({ stage: 'merged' })] }), '/work/app', { number: 4 })?.buttons.map((button) => button.key)).toEqual(['open']);
  });

  it('is nothing for another pull request, while the factory is off, or before the state is read', () => {
    expect(bannerOf(makeState({ jobs: [made()] }), '/work/app', { number: 5 })).toBeNull();
    expect(bannerOf(makeState({ jobs: [made()], enabled: false }), '/work/app', { number: 4 })).toBeNull();
    expect(bannerOf(undefined, '/work/app', { number: 4 })).toBeNull();
  });
});
