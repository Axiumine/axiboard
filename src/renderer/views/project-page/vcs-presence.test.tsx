// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VCS_STALE_MS, refreshVcs, resetVcs, subscribeVcs, tabWithRepo, vcsKey, vcsOf } from './vcs-presence';

const project = { id: 'p1', root: '/p', folders: [{ path: '/a' }] };

function answers(answer: unknown): ReturnType<typeof vi.fn> {
  const getProjectVcs = vi.fn(() => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)));
  Object.assign(window, { api: { getProjectVcs } });
  return getProjectVcs;
}

afterEach(() => {
  resetVcs();
  vi.useRealTimers();
});

describe('which version controls a project has', () => {
  it('is Git until main answers, and nothing moves before', () => {
    expect(vcsOf('p1')).toEqual({ git: true, hg: false });
    expect(tabWithRepo('p1', 'hg')).toBe('hg');
  });

  it('tells who listens when the answer changes, and asks again when old or of other folders', async () => {
    vi.useFakeTimers();
    const api = answers({ ok: true, git: false, hg: true });
    const heard = vi.fn();
    const stop = subscribeVcs(heard);
    await refreshVcs(project);
    await refreshVcs(project);
    expect(api).toHaveBeenCalledTimes(1);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(vcsKey('p1')).toBe('false true');
    await refreshVcs({ id: project.id, root: project.root });
    vi.advanceTimersByTime(VCS_STALE_MS);
    await refreshVcs({ id: project.id, root: project.root });
    await refreshVcs(project, { force: true });
    expect(api).toHaveBeenCalledTimes(4);
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
  });

  it('keeps what was known when the read fails or says no', async () => {
    answers(new Error('gone'));
    await refreshVcs(project);
    answers({ ok: false });
    await refreshVcs(project, { force: true });
    expect(vcsOf('p1')).toMatchObject({ git: true, hg: false });
    expect(tabWithRepo('p1', 'hg')).toBe('hg');
  });

  it('gives way from a tab the project does not have', async () => {
    answers({ ok: true, git: false, hg: true });
    await refreshVcs(project);
    expect(tabWithRepo('p1', 'git')).toBe('hg');
    expect(tabWithRepo('p1', 'hg')).toBe('hg');
    expect(tabWithRepo('p1', 'plan')).toBe('plan');
    answers({ ok: true, git: true, hg: false });
    await refreshVcs(project, { force: true });
    expect(tabWithRepo('p1', 'hg')).toBe('git');
    answers({ ok: true, git: false, hg: false });
    await refreshVcs(project, { force: true });
    expect(tabWithRepo('p1', 'git')).toBe('overview');
  });
});
