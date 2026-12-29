// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the computer says of a merge queue, made up for the tests.
import type { MergeQueueRepositoryDto, MergeQueueSetupDto, MergeQueueStateDto, QueueFailure, QueueItem } from '@axiboard/shared/remote/dto-merge-queue';

export const stateOf = (over: Partial<MergeQueueStateDto> = {}): MergeQueueStateDto => ({
  enabled: true,
  unsupported: null,
  repository: 'repo',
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
  ...over,
});

export const itemOf = (over: Partial<QueueItem> & Pick<QueueItem, 'id' | 'title'>): QueueItem => ({ state: 'queued', sender: null, sessionId: null, since: null, blockedBy: null, failure: null, ...over });

export const failureOf = (over: Partial<QueueFailure> = {}): QueueFailure => ({ reason: 'check-failed', summary: 'Two tests failed', gate: null, failedTest: null, files: [], hasLog: false, retry: false, ...over });

export const repositoryOf = (over: Partial<MergeQueueRepositoryDto> = {}): MergeQueueRepositoryDto => ({ root: '/work/repo', branch: 'main', check: 'npm test', gate: 'npm run gate', ownConfig: null, noHooks: null, shared: null, ...over });

export const setupOf = (over: Partial<MergeQueueSetupDto> = {}): MergeQueueSetupDto => ({ installed: true, installCommand: 'cargo install git-mq', integrationBranch: 'mq/integration', repositories: [repositoryOf()], ...over });
