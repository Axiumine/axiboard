// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { setGitlabNotice, useGitlabNotices } from '@/gitlab/queries';
import { NOTICE_MS } from '@/issues/notices';

jest.mock('@/remote/query', () => ({ queryClient: { invalidateQueries: jest.fn() } }));
// git/chosen-remotes.ts follows the connection for as long as the app runs.
jest.mock('@/store/connection', () => ({ useConnection: Object.assign(jest.fn(), { subscribe: jest.fn() }), onDesktopEvent: jest.fn() }));
jest.mock('@/worktrees/queries', () => ({ ask: jest.fn() }));

const noticeOf = (projectId: string) => useGitlabNotices.getState().byProject[projectId] ?? null;

describe('the line over the pages of a project', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    useGitlabNotices.setState({ byProject: {} });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('a done line goes by itself after a few seconds', () => {
    setGitlabNotice('p1', { kind: 'ok', text: 'Merged.' });
    expect(noticeOf('p1')?.text).toBe('Merged.');
    jest.advanceTimersByTime(NOTICE_MS - 1);
    expect(noticeOf('p1')?.text).toBe('Merged.');
    jest.advanceTimersByTime(2);
    expect(noticeOf('p1')).toBeNull();
  });

  it('a newer line is not taken away by the timer of the one before', () => {
    setGitlabNotice('p1', { kind: 'ok', text: 'Merged.' });
    jest.advanceTimersByTime(NOTICE_MS - 1000);
    setGitlabNotice('p1', { kind: 'error', text: 'GitLab did not do it.' });
    jest.advanceTimersByTime(5000);
    expect(noticeOf('p1')?.text).toBe('GitLab did not do it.');
  });

  it('a failure and a line still busy stay until they are closed or replaced, and each project has its own', () => {
    setGitlabNotice('p1', { kind: 'error', text: 'no' });
    setGitlabNotice('p2', { kind: 'busy', text: 'Merging…' });
    jest.advanceTimersByTime(NOTICE_MS * 3);
    expect([noticeOf('p1')?.text, noticeOf('p2')?.text]).toEqual(['no', 'Merging…']);
    setGitlabNotice('p1', null);
    expect(noticeOf('p1')).toBeNull();
  });
});
