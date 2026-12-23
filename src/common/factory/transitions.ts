// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The moves of a factory job between stages. Pure: every function returns the
// next state of the job (or a refusal) and never changes the job it is given.
// The engine applies the result: a key that is absent from it is cleared on the job
// (question, humanReason, resumeStage), so a job that leaves needs-human drops them.
import type { FactoryJob, FactoryStage, HumanAction, HumanReason, StageOutcome } from './types';

/** Stages that hold a slot while a stage runs. */
const RUNNING_STAGES: ReadonlySet<FactoryStage> = new Set<FactoryStage>([
  'intake',
  'spec',
  'build',
  'gate',
  'review',
  'approve',
  'merging',
]);

/** Stages that wait for a person or for another job. */
const WAITING_STAGES: ReadonlySet<FactoryStage> = new Set<FactoryStage>([
  'queued',
  'needs-info',
  'needs-human',
  'pr-ready',
]);

/** Stages a job does not leave on its own (a stopped job can be resumed by a person). */
const FINAL_STAGES: ReadonlySet<FactoryStage> = new Set<FactoryStage>(['merged', 'rejected', 'stopped']);

/** What the transitions read of a job. */
type JobState = Pick<FactoryJob, 'stage' | 'round' | 'roundLimit' | 'level' | 'humanReason' | 'resumeStage' | 'question' | 'waitsFor'>;

interface Rounds {
  maxRounds: number;
}

/** The fields of a job after a move, or why the move is refused. */
type Transition =
  | {
      stage: FactoryStage;
      round: number;
      roundLimit: number;
      question?: string;
      humanReason?: HumanReason;
      resumeStage?: FactoryStage;
    }
  | { refused: string };

/** The moves of the normal flow, from each stage. The moves to merged, stopped and rejected are in canMove. */
const MOVES: Readonly<Record<FactoryStage, readonly FactoryStage[]>> = {
  // A job that waited for its parent, or for a job on the same paths, goes on in the stage it was in.
  queued: ['intake', 'spec', 'build', 'needs-human'],
  intake: ['spec', 'needs-info', 'needs-human'],
  'needs-info': ['intake'],
  spec: ['build', 'needs-human'],
  // Back to the queue: the base branch fails its own checks, before anything is built.
  build: ['gate', 'queued', 'needs-human'],
  gate: ['review', 'build', 'needs-human'],
  review: ['approve', 'build', 'needs-human'],
  // Back to the builder: a criterion that is not met, a conflict with the base branch, checks that fail once it came in.
  approve: ['merging', 'pr-ready', 'build', 'needs-human'],
  merging: ['build', 'needs-human'],
  // To the merge: the job it was stacked on is merged, and it may merge alone.
  'pr-ready': ['build', 'merging'],
  // A person's answer: feedback or the spec's approval build again, a retry runs the stage it failed in.
  'needs-human': [...RUNNING_STAGES],
  merged: [],
  rejected: [],
  stopped: [],
};

/** Whether a job in `from` may move to `to`. */
function canMove(from: FactoryStage, to: FactoryStage): boolean {
  // A stopped job resumes in the stage it was in, whichever it was.
  if (from === 'stopped') return !FINAL_STAGES.has(to);
  // A merged pull request ends any open job, and a person can stop any open job.
  if (to === 'merged' || to === 'stopped') return !FINAL_STAGES.has(from);
  // Rejection: the intake's own verdict, or a waiting job's. A person may reject any open job, a running one too (afterHuman, leave): that does not come here.
  if (to === 'rejected') return from === 'intake' || WAITING_STAGES.has(from);
  return MOVES[from].includes(to);
}

function refuse(text: string): Transition {
  return { refused: text };
}

function move(job: JobState, stage: FactoryStage): Transition {
  return { stage, round: job.round, roundLimit: job.roundLimit };
}

function needsHuman(job: JobState, humanReason: HumanReason, question: string): Transition {
  return {
    stage: 'needs-human',
    round: job.round,
    roundLimit: job.roundLimit,
    humanReason,
    question,
  };
}

/** The first round of a build, with the whole budget of rounds. */
function firstBuild(maxRounds: number): Transition {
  return { stage: 'build', round: 1, roundLimit: maxRounds };
}

/** Another round while the budget lasts, otherwise the person with `reason`. */
function nextRound(job: JobState, reason: HumanReason, question: string): Transition {
  if (job.round >= job.roundLimit) return needsHuman(job, reason, question);
  return { stage: 'build', round: job.round + 1, roundLimit: job.roundLimit };
}

/** A round the engine gives by itself, past the budget when it is used up: the caller counts how many it gives. */
function extraRound(job: Pick<FactoryJob, 'round' | 'roundLimit'>): { stage: 'build'; round: number; roundLimit: number } {
  const round = job.round + 1;
  return { stage: 'build', round, roundLimit: Math.max(job.roundLimit, round) };
}

function afterIntake(job: JobState, outcome: Extract<StageOutcome, { stage: 'intake' }>): Transition {
  if (outcome.decision === 'ACCEPT') return move(job, 'spec');
  if (outcome.decision === 'REJECT') return move(job, 'rejected');
  return {
    ...move(job, 'needs-info'),
    question: outcome.question ?? 'More information is needed to start.',
  };
}

function afterSpec(job: JobState, ctx: Rounds): Transition {
  if (job.level === 'spec') {
    return needsHuman(job, 'spec-review', 'Review the spec, then approve it to start the build.');
  }
  return firstBuild(ctx.maxRounds);
}

function afterBuild(job: JobState, outcome: Extract<StageOutcome, { stage: 'build' }>): Transition {
  if (outcome.status === 'READY') return move(job, 'gate');
  return needsHuman(job, 'blocked', outcome.blocked ?? 'The build is blocked.');
}

/** What the approver does not let through: a person decides, but at the level that merges alone the builder puts it right in another round. */
function notApproved(job: JobState, question: string | undefined): Transition {
  if (job.level !== 'merge') return needsHuman(job, 'escalation', question ?? 'The change needs a person to look at it.');
  return nextRound(job, 'rounds', `The approver did not let the change through after the last round: ${question ?? 'it gave no reason.'}`);
}

function afterApprove(job: JobState, outcome: Extract<StageOutcome, { stage: 'approve' }>): Transition {
  if (outcome.decision === 'ESCALATE') return notApproved(job, outcome.question);
  const unmet = outcome.unmet ?? [];
  if (unmet.length > 0) return nextRound(job, 'rounds', `Acceptance criteria are not met after the last round: ${unmet.join('; ')}.`);
  return move(job, job.level === 'merge' ? 'merging' : 'pr-ready');
}

function afterGate(job: JobState, outcome: Extract<StageOutcome, { stage: 'gate' }>): Transition {
  if (outcome.pass) return move(job, 'review');
  return nextRound(job, 'gate', outcome.why ?? 'The checks still fail after the last round.');
}

/** `repeated`: a problem the review before this one reported too: a person is asked, whatever rounds are left. */
function afterReview(job: JobState, changes: readonly unknown[], repeated?: string): Transition {
  if (changes.length === 0) return move(job, 'approve');
  if (repeated !== undefined) return needsHuman(job, 'rounds', `The reviewers found the same problem in two reviews in a row. Say what to do about it, or reject the job. ${repeated}`);
  return nextRound(job, 'rounds', 'The reviewers still ask for changes after the last round.');
}

function afterMerging(job: JobState, outcome: Extract<StageOutcome, { stage: 'merging' }>): Transition {
  if (outcome.ok) return move(job, 'merged');
  if (outcome.again === true) return extraRound(job);
  return needsHuman(job, 'merge', outcome.error ?? 'The merge failed.');
}

/** The next state of a job after its stage reported `outcome`. */
function afterOutcome(job: JobState, outcome: StageOutcome, ctx: Rounds): Transition {
  if (job.stage !== outcome.stage)
    return refuse(`A ${outcome.stage} result does not fit a job in ${job.stage}.`);
  switch (outcome.stage) {
    case 'intake':
      return afterIntake(job, outcome);
    case 'spec':
      return afterSpec(job, ctx);
    case 'build':
      return afterBuild(job, outcome);
    case 'gate':
      return afterGate(job, outcome);
    case 'review':
      return afterReview(job, outcome.changes, outcome.repeated);
    case 'approve':
      return afterApprove(job, outcome);
    case 'merging':
      return afterMerging(job, outcome);
  }
}

/** The next state of a job after a stage failed to run: a person looks at the error, then retries the stage. */
function afterError(job: Pick<FactoryJob, 'stage' | 'round' | 'roundLimit'>, message: string): Transition {
  return {
    stage: 'needs-human',
    round: job.round,
    roundLimit: job.roundLimit,
    humanReason: 'error',
    question: message,
    resumeStage: job.stage,
  };
}

/** What a person was asked, kept on a job while it is stopped: it comes back when the job resumes. */
function asked(job: JobState): { question?: string; humanReason?: HumanReason } {
  return {
    ...(job.question === undefined ? {} : { question: job.question }),
    ...(job.humanReason === undefined ? {} : { humanReason: job.humanReason }),
  };
}

/** A stopped job goes back where it was: a question waits for its answer again, any other stage runs again. */
function resume(job: JobState, stage: FactoryStage): Transition {
  return stage === 'needs-human' || stage === 'needs-info' ? { ...move(job, stage), ...asked(job) } : move(job, stage);
}

/** A retry runs again the stage a job failed in, or the one it was stopped in. */
function retry(job: JobState): Transition {
  // A job held back by a base branch whose checks fail: the person starts it anyway.
  if (job.stage === 'queued' && job.waitsFor === 'base') return move(job, job.resumeStage ?? 'build');
  const waitsOnError = job.stage === 'needs-human' && job.humanReason === 'error';
  if (!waitsOnError && job.stage !== 'stopped') return refuse(`Nothing to retry in ${job.stage}.`);
  if (job.resumeStage === undefined) return refuse('The job does not say which stage to run again.');
  return job.stage === 'stopped' ? resume(job, job.resumeStage) : move(job, job.resumeStage);
}

function feedback(job: JobState, ctx: Rounds): Transition {
  // Words for a builder at work: it stops, reads them and goes on with the same round.
  if (job.stage === 'build') return { stage: 'build', round: job.round, roundLimit: job.roundLimit };
  if (job.stage !== 'needs-human' && job.stage !== 'pr-ready') {
    return refuse(`Feedback does not fit a job in ${job.stage}.`);
  }
  // What a person says at the review of the spec is about the spec: it is written again, and shown again for approval.
  if (job.humanReason === 'spec-review') return move(job, 'spec');
  return {
    stage: 'build',
    round: job.round + 1,
    roundLimit: job.round + ctx.maxRounds,
  };
}

function approveSpec(job: JobState, ctx: Rounds): Transition {
  if (job.stage !== 'needs-human' || job.humanReason !== 'spec-review') {
    return refuse('There is no spec waiting for approval.');
  }
  return firstBuild(ctx.maxRounds);
}

/**
 * The stage a stopped job comes back to: where it was, the stage a failed job was to run again, or the stage a job that
 * waits in the queue was held for (the engine puts it back in the queue when it still has to wait).
 */
function stoppedIn(job: JobState): FactoryStage {
  const failed = job.stage === 'needs-human' && job.humanReason === 'error';
  const waiting = job.stage === 'queued';
  return (failed || waiting) && job.resumeStage !== undefined ? job.resumeStage : job.stage;
}

/**
 * An open job (not merged, rejected or stopped) goes to `stage`; a stopped one keeps what it was asked. A stopped job can
 * still be rejected: it holds its worktree, which nothing else takes away.
 */
function leave(job: JobState, stage: 'rejected' | 'stopped'): Transition {
  const thrownAway = job.stage === 'stopped' && stage === 'rejected';
  if (FINAL_STAGES.has(job.stage) && !thrownAway) return refuse(`The job is already ${job.stage}.`);
  return stage === 'stopped' ? { ...move(job, stage), resumeStage: stoppedIn(job), ...asked(job) } : move(job, stage);
}

/** The next state of a job after a person's `action`. */
function afterHuman(job: JobState, action: HumanAction, ctx: Rounds): Transition {
  switch (action.op) {
    case 'answer':
      return job.stage === 'needs-info'
        ? move(job, 'intake')
        : refuse(`There is no question to answer in ${job.stage}.`);
    case 'feedback':
      return feedback(job, ctx);
    case 'approve-spec':
      return approveSpec(job, ctx);
    case 'retry':
      return retry(job);
    case 'reject':
      return leave(job, 'rejected');
    case 'stop':
      return leave(job, 'stopped');
  }
}

export { RUNNING_STAGES, WAITING_STAGES, FINAL_STAGES, canMove, afterOutcome, afterHuman, afterError, extraRound };
