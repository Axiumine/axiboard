// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a person can do to a job, and the words that go with it: which buttons a job that waits for the user offers in the
// inbox and which in its panel, why it waits, what it asks, and what each box of words is called. The desktop's tab and the
// phone's read the same rules. Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { FactoryLevel, FactoryStage, HumanReason, StageProvider } from './factory-types';
import { FINAL_STAGES, canFeedback, isLocalReady, jobCostText, prOfJob, stageLabelOf } from './factory-board-model';
import { LEVEL_LABELS, PROVIDER_LABELS, REASON_LABELS } from './factory-labels';

/** What these rules read of a job: a job of the desktop's state or of the phone's. */
interface JobAsk {
  stage: FactoryStage;
  humanReason?: HumanReason;
  waitsFor?: 'base' | 'checks' | 'queue';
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

/** Where in the inbox a job is to be shown: at the box of the answer it asks for, or at the spec that waits. */
type AskPlace = 'answer' | 'spec';

/** Why a job cannot be shown there any more, null when it can: what asked for it was read a while ago. */
function goneText(job: Pick<JobAsk, 'stage' | 'humanReason'> | undefined, at?: AskPlace): string | null {
  if (!job) return 'This job is no longer there.';
  if (at === 'answer' && job.stage !== 'needs-info') return 'This question is no longer open: it was answered, or the job went on.';
  return at === 'spec' && !isSpecReview(job) ? 'This spec no longer waits for your approval.' : null;
}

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

/** Whether a job is held in the queue by a base branch whose checks fail: a person may start it all the same. */
const heldByBase = (job: Pick<JobAsk, 'stage' | 'waitsFor'>): boolean => job.stage === 'queued' && job.waitsFor === 'base';

/** Whether a builder is at work on the job: what a person sends it is read at once, in the same round. */
const canMessage = (job: Pick<JobAsk, 'stage' | 'worktree' | 'hasWorktree'>): boolean => job.stage === 'build' && (job.worktree !== undefined || job.hasWorktree === true);

/** Whether a person may write to the builder of the job: for another round, or while it works where the computer takes that. */
const takesWords = (job: JobAsk, messages: boolean): boolean => canFeedback(job) || (messages && canMessage(job));

/** The buttons of a job's panel: stop what is open, retry a failure or a stop (or start what a failing base branch holds), feedback where there is a worktree, reject what is open or stopped. `messages`: the computer takes a message for a builder at work (an older one, which a phone may talk to, refuses it). */
function drawerActions(job: JobAsk, computer: { messages: boolean } = { messages: true }): DrawerAction[] {
  const open = !FINAL_STAGES.includes(job.stage);
  const actions: DrawerAction[] = [];
  if (open) actions.push('stop');
  if ((job.stage === 'needs-human' && job.humanReason === 'error') || job.stage === 'stopped' || heldByBase(job)) actions.push('retry');
  if (takesWords(job, computer.messages)) actions.push('feedback');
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
  return job.stage === 'pr-ready' ? 'Ready for your review and merge.' : (job.question ?? job.error);
}

/** The words on the buttons of a job in the inbox, and of its panel. */
const ROW_ACTION_LABELS: Readonly<Record<RowAction, string>> = {
  answer: 'Answer',
  'approve-spec': 'Approve spec',
  changes: 'Ask for changes',
  retry: 'Retry',
  feedback: 'Feedback',
  reject: 'Reject',
};

const DRAWER_ACTION_LABELS: Readonly<Record<DrawerAction, string>> = { stop: 'Stop', retry: 'Retry', feedback: 'Feedback', reject: 'Reject' };

/** The words of a button of the panel, for this job. */
const drawerLabel = (job: Pick<JobAsk, 'stage' | 'waitsFor'>, action: DrawerAction): string => (action === 'retry' && heldByBase(job) ? 'Start anyway' : DRAWER_ACTION_LABELS[action]);

/** The button that opens a job from the inbox. */
const OPEN_LABEL = 'Open';

/** What a person says to a job, as the engine takes it: an answer, feedback (also the changes asked of a spec) or a reason to reject. */
type Words = { op: 'answer'; text: string } | { op: 'feedback'; text: string } | { op: 'reject'; reason: string };

function wordsOf(mode: ComposerMode, text: string): Words {
  if (mode === 'answer') return { op: 'answer', text };
  return mode === 'reject' ? { op: 'reject', reason: text } : { op: 'feedback', text };
}

/** The box of words a button of a job opens: the ones that take words, each with its mode. */
const MODE_OF: Readonly<Partial<Record<RowAction | DrawerAction, ComposerMode>>> = { answer: 'answer', changes: 'changes', feedback: 'feedback', reject: 'reject' };

/** The words of the spec of a job that waits for its approval, and the note when it is not there. */
const SPEC_LABELS = { show: 'Show the spec', hide: 'Hide the spec', missing: 'The spec is not there.' } as const;

const specToggleLabel = (open: boolean): string => (open ? SPEC_LABELS.hide : SPEC_LABELS.show);

/** Whether the builder's session opens as a session of the user's own (only Claude Code's does). */
const builtOnClaude = (job: { builderProvider?: StageProvider }): boolean => (job.builderProvider ?? 'claude') === 'claude';

/** Who built a job that Claude Code did not, as a note ("Built on Codex"), or null. */
const builtOnNote = ({ builderProvider }: { builderProvider?: StageProvider }): string | null => (builderProvider === undefined || builderProvider === 'claude' ? null : `Built on ${PROVIDER_LABELS[builderProvider]}`);

/** Why a rejected job was rejected, as the panel says it, or null. */
const rejectedNote = (job: { stage: FactoryStage; question?: string }): string | null => (job.stage === 'rejected' && job.question ? `Rejected: ${job.question}` : null);

/** One fact of a job's panel. A path is shown as one; a fact with an address opens it. */
interface Fact {
  label: string;
  value: string;
  path?: true;
  url?: string;
}

/** What the panel of a job lists first: its stage, level, folder, branch, pull request and cost; a fact the job does not have is left out. */
function factsOf(
  job: JobAsk & {
    level: FactoryLevel;
    folder?: string;
    branch?: string;
    costUsd: number;
    runs?: readonly { costUsd: number; costNotMeasured?: true; tokens?: { input: number; output: number } }[];
    pr?: { number: number; url: string };
    prUrl?: string;
  },
): Fact[] {
  const pr = prOfJob(job);
  const facts: Fact[] = [
    { label: 'Stage', value: stageLabelOf(job) },
    { label: 'Level', value: LEVEL_LABELS[job.level] },
  ];
  if (job.folder !== undefined) facts.push({ label: 'Folder', value: job.folder, path: true });
  if (job.branch) facts.push({ label: 'Branch', value: job.branch, path: true });
  if (pr) facts.push({ label: 'Pull request', value: `PR #${pr.number}`, ...(pr.url === undefined ? {} : { url: pr.url }) });
  facts.push({ label: 'Cost', value: jobCostText(job) });
  return facts;
}

export { COMPOSERS, SPEC_HELP, DRAWER_ACTION_LABELS, MODE_OF, OPEN_LABEL, ROW_ACTION_LABELS, SPEC_LABELS, builtOnClaude, builtOnNote, drawerActions, drawerLabel, factsOf, goneText, isSpecReview, questionOf, reasonOf, rejectedNote, rowActions, specToggleLabel, wordsOf };
export type { AskPlace, ComposerMode, DrawerAction, Fact, JobAsk, RowAction, Words };
