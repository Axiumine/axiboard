// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// stages.ts: the stage runner of the software factory. Each method runs one stage of a job through headless Claude (the
// judges only read; the builder edits its worktree), checks the structured answer, writes the stage's files in the job
// folder and says how the stage came out. A run that failed, or answered something unusable, throws an Error with the
// reason in plain words; its costUsd property holds what the run cost when that is known.

import type { ApproveOutput, BuildOutput, IntakeOutput, ReviewOutput, SpecOutput } from '../../common/factory/outputs';
import { decisionFile, intakeFile, specFile } from '../../common/factory/stage-files';
import type { FactoryJob, FactorySettings, ReviewerRole, StageOutcome, StageProvider } from '../../common/factory/types';
import { rulesOf } from '../../../shared/src/factory-rules';
import { runnerOf } from './agent-run';
import { diffWasCut } from './diff-cut';
import type { BuildInput, StageRunInfo, StopFacts } from './engine-types';
import { approvePrompt, buildPrompt, intakePrompt, specPrompt } from './prompts';
import { APPROVE_SCHEMA, BUILD_SCHEMA, INTAKE_SCHEMA, SPEC_SCHEMA } from './schemas';
import { buildDocument, feedbackFor, latestFeedback } from './stage-build';
import { itemFile } from './stage-item';
import { DECISIONS_FILE } from './decisions';
import { giveOpinion } from './stage-opinion';
import type { OpinionResult } from './stage-opinion';
import { runReview } from './stage-review';
import type { Keeper } from './stage-review';
import { BUILD_TIMEOUT_MS, JUDGE_TIMEOUT_MS, numbered, promptContext, providerOf, runStage, worktreeOf } from './stage-run';
import type { RunHook, StageDeps, StagePlan } from './stage-run';

type StageResult<T> = { outcome: StageOutcome; output: T; costUsd: number; runs: StageRunInfo[] };

type Judged = 'intake' | 'spec' | 'approve';
type JudgePlan<T> = Pick<StagePlan<T>, 'cwd' | 'prompt' | 'schema'> & { name: Judged };

const ANSWER = /^answer-\d+\.md$/;
/** What the engine wrote when nobody answered in time (engine-questions.ts). */
const ASSUMED = /^assumed-\d+\.md$/;
/** What the engine wrote of a build that stopped, for the spec that is written again. */
const REWORK = /^rework-\d+\.md$/;

/** The plan of a judge stage: it reads, on the provider and the model the settings give the stage, at high effort. */
function judgePlan<T>(settings: FactorySettings, plan: JudgePlan<T>, instead: RunHook['instead']): StagePlan<T> {
  return {
    ...plan,
    log: `${plan.name}.log`,
    mode: 'judge',
    ...runnerOf(settings, plan.name, settings.models[plan.name], instead),
    effort: 'high',
    budgetUsd: settings.budgets.judgeUsd,
    timeoutMs: JUDGE_TIMEOUT_MS,
  };
}

function intakeOutcome(output: IntakeOutput): StageOutcome {
  const question = output.questions.join('\n');
  return { stage: 'intake', decision: output.decision, ...(output.decision === 'NEEDS-INFO' && question !== '' ? { question } : {}) };
}

function approveOutcome(output: ApproveOutput): StageOutcome {
  const question = output.forHuman.trim();
  return { stage: 'approve', decision: output.decision, ...(output.decision === 'ESCALATE' && question !== '' ? { question } : {}) };
}

type Hooked<T> = (job: FactoryJob, hook?: RunHook) => Promise<T>;

/** One judge stage, run with the model of the stage, in the folder it names. */
function judge<T>(deps: StageDeps, job: FactoryJob, plan: JudgePlan<T>, hook: RunHook) {
  return runStage<T>(deps, job, judgePlan(deps.settings(job.projectId), plan, hook.instead), hook);
}

async function intake(deps: StageDeps, job: FactoryJob, hook: RunHook): Promise<StageResult<IntakeOutput>> {
  deps.files.write(job.projectId, job.id, 'item.md', itemFile(job.item));
  const names = deps.files.list(job.projectId, job.id);
  const files = { answers: numbered(names, ANSWER), assumed: numbered(names, ASSUMED), precedents: names.filter((name) => name === DECISIONS_FILE) };
  const run = await judge<IntakeOutput>(
    deps,
    job,
    {
      name: 'intake',
      cwd: job.folder,
      prompt: intakePrompt(await promptContext(deps, job, { ...files, provider: providerOf(deps, job, 'intake', hook) })),
      schema: INTAKE_SCHEMA,
    },
    hook,
  );
  deps.files.write(job.projectId, job.id, 'intake.md', intakeFile(run.output, job.item));
  return { outcome: intakeOutcome(run.output), output: run.output, costUsd: run.costUsd, runs: [run.run] };
}

/** The spec: written from the item and intake, or written again with what a person said at its review (the latest feedback). */
async function spec(deps: StageDeps, job: FactoryJob, hook: RunHook): Promise<StageResult<SpecOutput>> {
  const names = deps.files.list(job.projectId, job.id);
  const extras = { feedback: latestFeedback(names), rework: numbered(names, REWORK).slice(-1), provider: providerOf(deps, job, 'spec', hook) };
  const run = await judge<SpecOutput>(
    deps,
    job,
    {
      name: 'spec',
      cwd: worktreeOf(job),
      prompt: specPrompt(await promptContext(deps, job, extras)),
      schema: SPEC_SCHEMA,
    },
    hook,
  );
  deps.files.write(job.projectId, job.id, 'spec.md', specFile(run.output, job.item));
  return { outcome: { stage: 'spec' }, output: run.output, costUsd: run.costUsd, runs: [run.run] };
}

/** What the engine asks of the build besides the spec: a merge to finish, another way for a failure that comes back. */
function asked({ conflict, repeated }: BuildInput): Pick<BuildInput, 'conflict' | 'repeated'> {
  return { ...(conflict === undefined ? {} : { conflict }), ...(repeated === undefined ? {} : { repeated }) };
}

/** The conversation flags of the build: a conversation to resume, a new one the engine named, or none yet (nothing to say). */
function sessionOf(input: BuildInput): Pick<StagePlan, 'session'> {
  if (input.sessionId === undefined) return {};
  return { session: input.resume ? { resume: input.sessionId } : { sessionId: input.sessionId } };
}

/** The sandbox of the builder, when the project asks for it and Claude Code builds: Codex has its own. */
async function sandboxFor(deps: StageDeps, job: FactoryJob, provider: StageProvider): Promise<Pick<StagePlan, 'sandbox'>> {
  if (provider !== 'claude' || deps.sandboxOf === undefined || !rulesOf(deps.settings(job.projectId)).sandboxBuilder) return {};
  return { sandbox: await deps.sandboxOf(worktreeOf(job)) };
}

async function build(deps: StageDeps, job: FactoryJob, input: BuildInput, hook: RunHook): Promise<StageResult<BuildOutput> & { sessionId: string | null }> {
  const settings = deps.settings(job.projectId);
  const feedback = feedbackFor(deps, job, input.feedback);
  const agent = input.agent ?? runnerOf(settings, 'build', settings.models.build, hook.instead);
  const run = await runStage<BuildOutput>(
    deps,
    job,
    {
      name: 'build',
      log: 'build.log',
      mode: 'builder',
      cwd: worktreeOf(job),
      prompt: buildPrompt(await promptContext(deps, job, { feedback, provider: agent.provider, builder: true, ...asked(input) })),
      provider: agent.provider,
      model: agent.model,
      effort: 'high',
      schema: BUILD_SCHEMA,
      budgetUsd: settings.budgets.buildUsd,
      timeoutMs: BUILD_TIMEOUT_MS,
      ...sessionOf(input),
      ...(await sandboxFor(deps, job, agent.provider)),
    },
    hook,
  );
  const old = deps.files.read(job.projectId, job.id, 'build.md');
  deps.files.write(job.projectId, job.id, 'build.md', buildDocument(run.output, job.round, old));
  const outcome: StageOutcome = run.output.status === 'BLOCKED' ? { stage: 'build', status: 'BLOCKED', blocked: run.output.blocked } : { stage: 'build', status: 'READY' };
  return { outcome, output: run.output, costUsd: run.costUsd, sessionId: run.sessionId ?? input.sessionId ?? null, runs: [run.run] };
}

async function approve(deps: StageDeps, job: FactoryJob, hook: RunHook): Promise<StageResult<ApproveOutput>> {
  const feedback = latestFeedback(deps.files.list(job.projectId, job.id));
  const diffCut = diffWasCut(deps.files.read(job.projectId, job.id, `round-${job.round}/diff.patch`));
  const run = await judge<ApproveOutput>(
    deps,
    job,
    {
      name: 'approve',
      cwd: worktreeOf(job),
      prompt: approvePrompt(await promptContext(deps, job, { feedback, diffCut, alone: job.level === 'merge', provider: providerOf(deps, job, 'approve', hook) })),
      schema: APPROVE_SCHEMA,
    },
    hook,
  );
  deps.files.write(job.projectId, job.id, 'decision.md', decisionFile(run.output));
  return { outcome: approveOutcome(run.output), output: run.output, costUsd: run.costUsd, runs: [run.run] };
}

/** The runner of the stages. Each method takes, last, a hook that hears of the function that kills the run. */
function createStageRunner(deps: StageDeps): {
  intake: Hooked<StageResult<IntakeOutput>>;
  spec: Hooked<StageResult<SpecOutput>>;
  build(job: FactoryJob, input: BuildInput, hook?: RunHook): Promise<StageResult<BuildOutput> & { sessionId: string | null }>;
  review: Hooked<{ outcome: StageOutcome; outputs: Partial<Record<ReviewerRole, ReviewOutput>>; costUsd: number; runs: StageRunInfo[] }>;
  approve: Hooked<StageResult<ApproveOutput>>;
  opinion(job: FactoryJob, stop: StopFacts, hook?: RunHook): Promise<OpinionResult>;
} {
  const keeper: Keeper = new Map();
  return {
    intake: (job, hook = {}) => intake(deps, job, hook),
    spec: (job, hook = {}) => spec(deps, job, hook),
    build: (job, input, hook = {}) => build(deps, job, input, hook),
    review: (job, hook = {}) => runReview(deps, job, hook, keeper),
    approve: (job, hook = {}) => approve(deps, job, hook),
    opinion: (job, stop, hook = {}) => giveOpinion(deps, job, stop, hook),
  };
}

export { createStageRunner };
export type { StageResult };
