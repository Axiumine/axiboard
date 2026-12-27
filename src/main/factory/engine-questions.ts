// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// engine-questions.ts: a question of the intake that nobody answers in time. With the rule `questionHours` set, the question says what the
// factory would go on with, and until when it waits; then the job goes back to intake with that as an assumption. Only when every choice can
// be undone, by the judge's word, and once for a job. A job that merges alone does not wait at all, unless the rule gives it hours. The pull
// request says what was assumed, and an answer that comes later is feedback.
import { rulesOf } from '../../../shared/src/factory-rules';
import type { IntakeOutput } from '../../common/factory/outputs';
import type { FactoryJob, JobRecovery } from '../../common/factory/types';
import type { EngineCtx, Moved } from './engine-core';
import { apply, currentJob, moveTo } from './engine-core';

const HOUR_MS = 60 * 60_000;
const NO_ANSWER = '\n\nWithout an answer within ';

/** What the job remembers of its recoveries, without a wait for an answer that is over. */
function withoutWait(recovery: JobRecovery | undefined): JobRecovery {
  const rest = { ...recovery };
  delete rest.assume;
  return rest;
}

/** What the factory would go on with; null when an answer is missing, or a choice cannot be undone. */
function assumption({ questions, assumed }: Pick<IntakeOutput, 'questions' | 'assumed'>): string | null {
  const answers = assumed.map(({ answer }) => answer.trim());
  const safe = questions.length > 0 && answers.length >= questions.length && !answers.includes('') && assumed.every(({ reversible }) => reversible);
  return safe ? answers.join('\n') : null;
}

interface Asked {
  t: Moved;
  patch: Partial<FactoryJob>;
  /** Nobody is asked: the job goes on at the next look of the engine. */
  silent: boolean;
}

/** The question of a job that needs an answer, with how long it waits when it does not wait for ever. */
function askedUntil(ctx: EngineCtx, job: FactoryJob, t: Moved, output: Pick<IntakeOutput, 'questions' | 'assumed'>): Asked {
  const { recovery, level } = currentJob(ctx, job);
  const { questionHours } = rulesOf(ctx.deps.store.settings(job.projectId));
  const forEver = questionHours === 0 && level !== 'merge';
  const text = forEver || recovery?.assumed !== undefined ? null : assumption(output);
  if (text === null) return { t, patch: recovery?.assume === undefined ? {} : { recovery: withoutWait(recovery) }, silent: false };
  const until = new Date(ctx.deps.now().getTime() + questionHours * HOUR_MS).toISOString();
  if (questionHours === 0) return { t, patch: { recovery: { ...recovery, assume: { text, until } } }, silent: true };
  const wait = `${NO_ANSWER}${questionHours} ${questionHours === 1 ? 'hour' : 'hours'} the factory goes on with:\n${text}`;
  return { t: { ...t, question: `${String(t.question)}${wait}` }, patch: { recovery: { ...recovery, assume: { text, until } } }, silent: false };
}

/** The question without what the factory said of its wait. */
const questionAlone = (question: string): string => question.split(NO_ANSWER, 1).join('');

/** Goes on with what was assumed for the jobs whose question waited long enough. */
function assumeAnswers(ctx: EngineCtx, projectId: string): void {
  const { store, files, now } = ctx.deps;
  const at = now().toISOString();
  for (const job of store.listJobs(projectId)) {
    const assume = job.stage === 'needs-info' ? job.recovery?.assume : undefined;
    if (assume === undefined || assume.until > at) continue;
    files.write(projectId, job.id, 'assumed-1.md', `You asked:\n${questionAlone(String(job.question))}\n\nThe factory goes on with:\n${assume.text}\n`);
    apply(ctx, job, {
      kind: 'recovered',
      t: moveTo(job, 'intake'),
      patch: { recovery: { ...withoutWait(job.recovery), assumed: { text: assume.text, at } } },
      data: { move: 'assume', why: assume.text.replaceAll('\n', ' ') },
      silent: true,
    });
  }
}

export { askedUntil, assumeAnswers, questionAlone };
