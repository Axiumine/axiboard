// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import { forgesOf, olderForges } from '../forges';

jest.mock('@/remote/query', () => ({ queryClient: {} }));
jest.mock('@/store/connection', () => ({ useConnection: jest.fn(), useCapability: jest.fn() }));
jest.mock('@/worktrees/queries', () => ({ ask: jest.fn() }));

const hub = { path: '/w/hub', github: true, gitlab: false, otherHosts: [] };
const lab = { path: '/w/lab', github: false, gitlab: true, otherHosts: [] };

describe('the services of a repository', () => {
  it('are what the computer said; for a path it did not list, the first one\'s', () => {
    const answer = { ok: true, repositories: [hub, lab] };
    expect(forgesOf(answer, '/w/lab')).toBe(lab);
    expect(forgesOf(answer, '/w/hub/vendor')).toBe(hub);
    expect(forgesOf(answer, null)).toBe(hub);
  });

  it('are not known before the answer, or when it failed; a project without repositories is on neither', () => {
    expect(forgesOf(undefined, '/w/hub')).toBeNull();
    expect(forgesOf({ error: 'no' }, '/w/hub')).toBeNull();
    expect(forgesOf({ ok: true, repositories: [] }, '/w/hub')).toEqual({ path: '', github: false, gitlab: false, otherHosts: [] });
  });

  it('on a computer that does not tell them: GitHub always, GitLab when glab says so', () => {
    expect(olderForges('/w/hub', false)).toEqual(hub);
    expect(olderForges(null, true)).toEqual({ path: '', github: true, gitlab: true, otherHosts: [] });
  });
});
