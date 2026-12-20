// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a person can do to a job, and the words that go with it: which buttons a job that waits for the user offers in the
// inbox and which in its panel, why it waits, what it asks, and what each box of words is called. The desktop's tab and the
// phone's read the same rules. Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { FactoryStage, HumanReason } from './factory-types';
import { FINAL_STAGES, canFeedback, isLocalReady, stageLabelOf } from './factory-board-model';
import { REASON_LABELS } from './factory-labels';

/** What these rules read of a job: a job of the desktop's state or of the phone's. */
interface JobAsk {
  stage: FactoryStage;
  humanReason?: HumanReason;
  question?: string;
  error?: string;
  worktree?: string;
  hasWorktree?: boolean;
  pr?: unknown;
  prNumber?: number;
}

type ComposerMode = 'answer' | 'feedback' | 'changes' | 'reject';

/** What the box of words is called, and its button, for each thing a person says to a job. */
const COMPOSERS: Readonly<Record<ComposerMode, { label: string; submit: string }>> = {
  answer: { label: 'Your answer', submit: 'Send' },
  feedback: { label: 'What should change?', submit: 'Send feedback' },
  changes: { label: 'What should change in the spec?', submit: 'Send changes' },
  reject: { label: 'Why reject it?', submit: 'Reject' },
};

/** What sending changes at spec review does (the engine writes the spec again and asks for the approval again). */
const SPEC_HELP = 'The spec will be written again with your words, and you approve it before the build starts.';

const isSpecReview = (job: Pick<JobAsk, 'stage' | 'humanReason'>): boolean => job.stage === 'needs-human' && job.humanReason === 'spec-review';

type RowAction = 'answer' | 'approve-spec' | 'changes' | 'retry' | 'feedback' | 'reject';

/** The buttons of a job in the inbox, in the order they are shown: it may always be rejected. */
function rowActions(job: JobAsk): RowAction[] {
  const specReview = isSpecReview(job);
  const actions: RowAction[] = [];
  if (job.stage === 'needs-info') actions.push('answer');
  if (specReview) actions.push('approve-spec', 'changes');
  if (job.stage === 'needs-human' && job.humanReason === 'error') actions.push('retry');
  if (!specReview && canFeedback(job)) actions.push('feedback');
  actions.push('reject');
  return actions;
}

type DrawerAction = 'stop' | 'retry' | 'feedback' | 'reject';

/** The buttons of a job's panel: stop what is open, retry a failure or a stop, feedback where there is a worktree, reject what is open or stopped. */
function drawerActions(job: JobAsk): DrawerAction[] {
  const open = !FINAL_STAGES.includes(job.stage);
  const actions: DrawerAction[] = [];
  if (open) actions.push('stop');
  if ((job.stage === 'needs-human' && job.humanReason === 'error') || job.stage === 'stopped') actions.push('retry');
  if (canFeedback(job)) actions.push('feedback');
  if (open || job.stage === 'stopped') actions.push('reject');
  return actions;
}

/** Why the job is in the inbox: a question, the pull request or branch that is ready, or the reason it needs the user. */
function reasonOf(job: JobAsk): string {
  if (job.stage === 'needs-info') return 'Question';
  if (job.stage === 'pr-ready') return isLocalReady(job) ? stageLabelOf(job) : 'Ready for review';
  return job.humanReason ? REASON_LABELS[job.humanReason] : 'Needs you';
}

/** What the job asks of the user: its question, else its error; for a pull request that is ready, that it waits for the user's review and merge. */
function questionOf(job: JobAsk): string | undefined {
  return job.stage === 'pr-ready' ? 'Ready for your review and merge.' : job.question ?? job.error;
}

export { COMPOSERS, SPEC_HELP, drawerActions, isSpecReview, questionOf, reasonOf, rowActions };
export type { ComposerMode, DrawerAction, JobAsk, RowAction };
