// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';
import type { MergeQueueStateDto, QueueItem } from '@axiboard/shared/remote/dto-merge-queue';

import type { Project } from '@/projects/model';
import { queueGroups, queueMeta, senderName, sinceText } from '../model';

const NOW = Date.parse('2026-01-15T10:30:00Z');
const item = (id: string, more: Partial<QueueItem> = {}): QueueItem => ({
  id,
  title: `feat: ${id}`,
  state: 'queued',
  sender: null,
  sessionId: null,
  since: null,
  blockedBy: null,
  failure: null,
  ...more,
});
const failure = { reason: 'conflict' as const, summary: '', gate: null, failedTest: null, files: ['a.txt'], hasLog: false, retry: true };
const project = {
  id: 'p',
  sessions: [{ sessionId: 's1', name: 'Cart' }],
  tracks: [{ sessions: [{ sessionId: 's2', aiTitle: 'Search' }, { sessionId: 's3', summary: 'Login' }, { sessionId: 's4' }] }],
} as unknown as Project;

describe('queueGroups', () => {
  it('lays the entries out by state, the last landed first, and leaves a rejected one with no card out', () => {
    const groups = queueGroups([item('a', { state: 'landed' }), item('b', { state: 'rejected', failure }), item('c', { state: 'rejected' }), item('d', { state: 'verifying' }), item('e'), item('f', { state: 'landed' })]);
    expect(groups.rejected.map((one) => one.id)).toEqual(['b']);
    expect(groups.verifying.map((one) => one.id)).toEqual(['d']);
    expect(groups.queued.map((one) => one.id)).toEqual(['e']);
    expect(groups.landed.map((one) => one.id)).toEqual(['f', 'a']);
  });
});

describe('senderName', () => {
  it('is the session\'s title in the project, in its tracks too, else the name in its squad, else "a session"', () => {
    expect(senderName(item('a', { sessionId: 's1' }), project)).toBe('Cart');
    expect(senderName(item('a', { sessionId: 's2' }), project)).toBe('Search');
    expect(senderName(item('a', { sessionId: 's3' }), project)).toBe('Login');
    expect(senderName(item('a', { sessionId: 's4', sender: 'api' }), project)).toBe('api');
    expect(senderName(item('a', { sessionId: 'gone', sender: 'web' }), project)).toBe('web');
    expect(senderName(item('a'), project)).toBe('a session');
  });
});

describe('sinceText', () => {
  it('says how long ago, and nothing when the queue does not say', () => {
    expect(sinceText(item('a', { since: NOW - 3 * 60_000 }), NOW)).toBe('3m ago');
    expect(sinceText(item('a'), NOW)).toBe('');
  });
});

describe('queueMeta', () => {
  const state = (more: Partial<MergeQueueStateDto>): MergeQueueStateDto => ({
    enabled: true,
    unsupported: null,
    repository: 'shop',
    landing: 'direct',
    target: 'main',
    paused: false,
    drain: 'idle',
    problem: null,
    autoFixer: false,
    mainFolder: null,
    check: null,
    items: [],
    sharedWith: [],
    ...more,
  });

  it('counts what waits for the user, and is nothing when nothing does', () => {
    expect(queueMeta(state({ items: [item('a', { state: 'rejected', failure })], drain: 'awaiting-approval' }))).toBe('2');
    expect(queueMeta(state({}))).toBeUndefined();
    expect(queueMeta(state({ enabled: false, drain: 'stopped' }))).toBeUndefined();
    expect(queueMeta(undefined)).toBeUndefined();
  });
});
