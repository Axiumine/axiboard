// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// engine-opinion.ts: before a job stops and waits for a person, a judge reads what happened and picks a move from the list its reason allows
// (stage-opinion.ts); the engine makes the move, or stops the job as it was about to. A stop for safety, an escalation, a spec to
// read or a parent that ended always goes to the person. The same stop gets one opinion, a job two at most, and an opinion that
// fails is no opinion: so nothing goes round for ever.
import { rulesOf } from '../../../shared/src/factory-rules';
import { extraRound } from '../../common/factory/transitions';
import type { FactoryJob, HumanReason, JobRecovery, RecoveryMove } from '../../common/factory/types';
import { budgetLeft } from './engine-budget';
import type { Change, EngineCtx, Moved, Run } from './engine-core';
import { currentJob, messageOf, moveTo, outdated } from './engine-core';
import { nobodyFor, stageOpts } from './engine-fallback';
import { recovered, writeFindings } from './engine-rounds';
import { failureSignature } from './failure-signature';
import { costOf } from './stage-run';

const MAX_OPINIONS = 2;

/** What the engine may do instead of asking, by why the job stops; a reason that is not here is always a person's. */
const ALLOWED: Partial<Record<HumanReason, readonly RecoveryMove[]>> = {
  error: ['retry'],
  blocked: ['respec'],
  gate: ['round', 'respec'],
  rounds: ['round', 'respec'],
  merge: ['round'],
};

/** A stop that may get a second opinion. */
interface Stop {
  reason: HumanReason;
  question: string;
  moves: readonly RecoveryMove[];
  signature: string;
}

/** What tells a stop from another: its reason, and what failed (the checks have the failure of the round, the others their question). */
function signatureOf(reason: HumanReason, question: string, recovery: JobRecovery | undefined): string {
  return `${reason}:${reason === 'gate' ? (recovery?.failure?.signature ?? '') : failureSignature(question)}`;
}

/** Whether the job had its opinions, or one on this very stop. */
function isSpent(recovery: JobRecovery | undefined, signature: string): boolean {
  const opinions = recovery?.opinions ?? [];
  return opinions.length >= MAX_OPINIONS || opinions.some((one) => one.signature === signature);
}

/** Why the change stops the job for a person; not for a commit withdrawn from the merge queue, or a queue that is off or gave up: those are a person's. */
function reasonOf({ t, data }: Change): HumanReason | undefined {
  return t?.stage === 'needs-human' && data?.queue !== true ? t.humanReason : undefined;
}

/** The stop a change makes, when a second opinion on it is allowed now. */
function stopOf(ctx: EngineCtx, job: FactoryJob, change: Change): Stop | null {
  const { t } = change;
  const reason = reasonOf(change);
  const moves = reason === undefined ? undefined : ALLOWED[reason];
  if (reason === undefined || moves === undefined || !rulesOf(ctx.deps.store.settings(job.projectId)).recover) return null;
  const question = String(t?.question);
  const { recovery } = currentJob(ctx, job);
  const signature = signatureOf(reason, question, recovery);
  return isSpent(recovery, signature) ? null : { reason, question, moves, signature };
}

/** Whether a judge can run now: the job and the day have dollars left, and somebody takes the stage. */
function canAsk(ctx: EngineCtx, job: FactoryJob, cost: number): boolean {
  const left = budgetLeft(ctx.deps, currentJob(ctx, job)) - cost;
  const others = ctx.providerQuotas.get(job.projectId) ?? {};
  const claude = ctx.quotas.get(job.projectId);
  return left > 0 && claude !== undefined && !nobodyFor(ctx, { claude, others }, job.projectId, 'approve');
}

/** What the agent that goes on reads: the guidance as a review of the round, or as what the new spec has to take in. */
function writeGuidance(ctx: EngineCtx, job: FactoryJob, stop: Stop, opinion: { move: RecoveryMove; why: string; guidance: string }): void {
  if (opinion.move === 'round') {
    writeFindings(ctx, job, 'second-opinion', { summary: opinion.why, findings: [{ where: `Round ${job.round}`, problem: stop.question, fix: opinion.guidance }] });
  }
  if (opinion.move === 'respec') {
    const { files } = ctx.deps;
    const earlier = files.list(job.projectId, job.id).filter((name) => name.startsWith('rework-')).length;
    files.write(job.projectId, job.id, `rework-${earlier + 1}.md`, `# What stopped the build\n${stop.question}\n\n# The cause\n${opinion.why}\n\n# What to do differently\n${opinion.guidance}\n`);
  }
}

/** Where a move takes the job. */
function moveOf(job: FactoryJob, move: RecoveryMove): Moved {
  if (move === 'round') return extraRound(job);
  return moveTo(job, move === 'respec' ? 'spec' : job.stage);
}

/** The change with the opinion counted on the job, and its cost. */
function counted(ctx: EngineCtx, job: FactoryJob, change: Change, opinion: { signature: string; move: RecoveryMove; cost: number }): Change {
  const { signature, move, cost } = opinion;
  // What the change says of the recovery itself (a failure it counted) comes with it.
  const before = change.patch?.recovery ?? currentJob(ctx, job).recovery;
  const opinions = [...(before?.opinions ?? []), { signature, move, at: ctx.deps.now().toISOString() }];
  return { ...change, cost: (change.cost ?? 0) + cost, patch: { ...change.patch, ...recovered(ctx, job, { ...before, opinions }) } };
}

/** The change that makes the move in place of the stop. */
function goesOn(change: Change, t: Moved, data: Record<string, unknown>): Change {
  const patch = { ...change.patch };
  delete patch.error;
  return { ...change, kind: 'recovered', t, patch, data: { ...change.data, ...data }, silent: true };
}

/** Asks the judge, and makes its move of the change; a move that is not on the list, or a job a person stopped meanwhile, changes nothing. */
async function judged(run: Run, job: FactoryJob, change: Change, stop: Stop): Promise<Change> {
  const { ctx } = run;
  const now = currentJob(ctx, job);
  const earlier = (now.recovery?.opinions ?? []).map(({ move, signature }) => `${move}, after a stop for ${signature.split(':', 1).join('')}`);
  const facts = { stage: job.stage, reason: stop.reason, question: stop.question, moves: stop.moves, earlier };
  const { output, costUsd } = await ctx.deps.stages.opinion(now, facts, stageOpts(run, job, 'approve'));
  const move = stop.moves.includes(output.move) ? output.move : 'person';
  const next = counted(ctx, job, change, { signature: stop.signature, move, cost: costUsd });
  if (move === 'person' || outdated(run)) return { ...next, data: { ...next.data, opinion: output.why } };
  writeGuidance(ctx, job, stop, { ...output, move });
  return goesOn(next, moveOf(job, move), { move, why: output.why, reason: stop.reason });
}

/** `change`, or what a second opinion makes of it when it stops the job. */
async function secondOpinion(run: Run, job: FactoryJob, change: Change): Promise<Change> {
  const { ctx } = run;
  const cost = change.cost ?? 0;
  const stop = stopOf(ctx, job, change);
  if (stop === null || !canAsk(ctx, job, cost)) return change;
  try {
    return await judged(run, job, change, stop);
  } catch (err) {
    ctx.deps.log(`factory: second opinion on ${job.id}: ${messageOf(err)}`);
    return { ...change, cost: cost + costOf(err) };
  }
}

export { secondOpinion };
