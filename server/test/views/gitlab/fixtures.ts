// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the GitLab views share: the answers GitLab gives, a menu chosen by its title, and keys on a dialog.
import type { JobRow, MergeRequestHead, MergeRequestRow, MrNote, MrPerson, MrTimelineItem, PipelineRow } from '@axiboard/shared/remote/dto-gitlab';
import type { Dialogs } from '../../../src/ui/contract';
import { isRecord } from '../../../src/ui/record';
import type { Screen } from '../../support/harness';

/** A commit and a discussion as GitLab names them: the engine takes no other shape. */
export const SHA = 'abc123'.padEnd(40, '0');
export const DISCUSSION = '1a2b3c4d';

export const person = (id: number, username: string, name = ''): MrPerson => ({ id, username, name, avatar: null });

export const mrRow = (over: Partial<MergeRequestRow> = {}): MergeRequestRow => ({
  iid: 7,
  id: 70,
  title: 'Add the thing',
  url: 'https://gitlab.example.com/g/p/-/merge_requests/7',
  state: 'opened',
  draft: false,
  ref: 'g/p!7',
  author: person(1, 'ann', 'Ann'),
  createdAt: null,
  updatedAt: null,
  mergedAt: null,
  closedAt: null,
  labels: [],
  assignees: [],
  reviewers: [],
  milestone: null,
  sourceBranch: 'feature',
  targetBranch: 'main',
  comments: 0,
  upvotes: 0,
  hasConflicts: false,
  mergeability: { code: 'mergeable', text: '', tone: 'none' },
  pipeline: null,
  approval: null,
  sha: SHA,
  ...over,
});

export const mrHead = (over: Partial<MergeRequestHead> = {}): MergeRequestHead => ({
  ...mrRow(),
  description: '',
  mergeWhenPipelineSucceeds: false,
  squash: false,
  removeSourceBranch: false,
  changesCount: 0,
  divergedCommits: 0,
  rebaseInProgress: false,
  mergeError: null,
  blockingDiscussionsResolved: true,
  locked: false,
  mergedBy: null,
  closedBy: null,
  canMerge: true,
  subscribed: false,
  sourceProjectId: 1,
  targetProjectId: 1,
  ...over,
});

export const note = (over: Partial<MrNote> = {}): MrNote => ({ id: 11, author: person(1, 'ann', 'Ann'), createdAt: null, updatedAt: null, edited: false, body: 'A comment', mine: false, resolvable: false, resolved: false, ...over });

type Thread = Extract<MrTimelineItem, { kind: 'thread' }>;

export const thread = (over: Partial<Thread> = {}): Thread => ({ kind: 'thread', id: DISCUSSION, resolvable: true, resolved: false, resolvedBy: null, resolvedAt: null, notes: [note()], position: null, ...over });

export const job = (over: Partial<JobRow> = {}): JobRow => ({
  id: 31,
  name: 'unit',
  stage: 'test',
  status: 'success',
  allowFailure: false,
  createdAt: null,
  startedAt: null,
  finishedAt: null,
  duration: null,
  queuedDuration: null,
  coverage: null,
  webUrl: null,
  failureReason: null,
  tags: [],
  runner: null,
  user: null,
  artifacts: [],
  hasArchive: false,
  artifactsExpireAt: null,
  erasedAt: null,
  pipelineId: null,
  ref: 'main',
  downstream: null,
  ...over,
});

export const pipeline = (over: Partial<PipelineRow> = {}): PipelineRow => ({
  id: 41,
  iid: null,
  projectId: null,
  sha: 'abc123',
  ref: 'main',
  tag: false,
  status: 'success',
  source: 'push',
  name: null,
  createdAt: null,
  updatedAt: null,
  startedAt: null,
  finishedAt: null,
  duration: null,
  queuedDuration: null,
  coverage: null,
  user: null,
  mrIid: null,
  webUrl: null,
  yamlErrors: null,
  ...over,
});

/** A field of the parameters a method was called with. */
export const field = (value: unknown, key: string): unknown => (isRecord(value) ? value[key] : undefined);

/** A pick answered with `>Title` takes the choice of that title, whatever place it has. */
export function byTitle(dialogs: Dialogs): Dialogs {
  return {
    ...dialogs,
    pick: async (asked) => {
      const answer = await dialogs.pick(asked);
      if (!answer?.startsWith('>')) return answer;
      const found = asked.choices.find((one) => one.title === answer.slice(1));
      if (!found) throw new Error(`No choice ${answer} in ${asked.choices.map((one) => one.title).join(' | ')}`);
      return found.id;
    },
  };
}

/** Chooses the entry at `at` of the pick dialog on screen. */
export async function choose(screen: Screen, at: number): Promise<void> {
  for (let step = 0; step < at; step += 1) await screen.press('down');
  await screen.press('return');
}
