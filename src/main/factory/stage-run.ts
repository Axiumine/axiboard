// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// stage-run.ts: what every stage of the software factory shares: the dependencies of the stage runner, the prompt context of
// a job, and the run of one headless Claude stage, which either gives back a checked structured answer or throws an Error
// that says why not (and carries what the run cost in its costUsd).

import path from 'path';
import type { FactoryJob, FactorySettings, FolderSettings, ProviderStage, ReviewerRole, StageProvider } from '../../common/factory/types';
import { capabilitiesOf } from '../../../shared/src/factory-capabilities';
import { defaultFolderSettings } from '../../common/factory/settings';
import type { Launch } from '../shell-run';
import type { AgentErrorKind, AgentStageResult, AgentStageSpec } from './agent-stage';
import { stageProvider } from './agent-run';
import { GRAPH_TOKEN_ENV } from './claude-args';
import type { StageRunInfo } from './engine-types';
import { effectiveCheck } from './folder-detect';
import type { FactoryGraph, JobGraph } from './graph';
import type { GraphServer } from './graph-server';
import type { createGitOps } from './git-ops';
import type { JobFiles } from './job-files';
import type { intakePrompt } from './prompts';
import { fits, schemaProblem } from './stage-validate';
import type { AnswerSchema } from './stage-validate';
import { fieldsOf } from '../../common/unknown-values';

type PromptContext = Parameters<typeof intakePrompt>[0];

interface StageDeps {
  files: JobFiles;
  /** One runner for every provider (agent-run.ts), bound to its deps. */
  runAgent(spec: AgentStageSpec): Promise<AgentStageResult>;
  /** Waits `ms` milliseconds before a run is tried again; a timer when the wiring gives none. */
  sleep?: (ms: number) => Promise<void>;
  gitOps: ReturnType<typeof createGitOps>;
  settings(projectId: string): FactorySettings;
  /** The shell profile, the env files and CLAUDE_CONFIG_DIR of the project, for a run in `cwd`. */
  launchFor(projectId: string, cwd: string): Promise<{ launch: Launch | null; env: Record<string, string> }>;
  /** What the job's change is measured from (its parent's branch or the base, on the remote when there is one). */
  baseRef(job: FactoryJob): Promise<string>;
  jobDir(projectId: string, jobId: string): string;
  openItems(projectId: string, jobId: string): { key: string; title: string }[];
  /** The code graph of the job's runs (graph.ts); without it no run starts an MCP server. */
  graph?: Pick<FactoryGraph, 'forJob'>;
  /** The server that confines a run to that graph (graph-server.ts): a run gets a token of its own, dead when it ends. */
  graphServer?: Pick<GraphServer, 'lease'>;
}

/** What every stage method takes last: a way to hear of the kill function of the run, to stop it. */
interface RunHook {
  onKill?: (kill: () => void) => void;
  /** A provider that names its conversation once it starts (Codex) says it here, as soon as it does. */
  onSession?: (id: string) => void;
}

/** One headless run: what it is, where it runs and what it is told. */
interface StagePlan<T = unknown> {
  /** For the messages and the log file: intake, build, review-code... */
  name: string;
  /** The live log, relative to the job folder. */
  log: string;
  mode: AgentStageSpec['mode'];
  cwd: string;
  prompt: string;
  /** Who runs the stage, and on which model (empty: the provider's own default). */
  provider: StageProvider;
  model: string;
  effort: string;
  schema: AnswerSchema<T>;
  budgetUsd: number;
  timeoutMs: number;
  /** A builder: a new conversation, or the one to resume. */
  session?: { sessionId: string } | { resume: string };
}

interface StageRun<T> {
  output: T;
  costUsd: number;
  sessionId: string | null;
  /** Who ran it, on which model, and what it cost. */
  run: StageRunInfo;
}

/** How long to wait before a run that hit a rate limit, or a passing fault of the provider, is tried again. */
const RETRY_WAIT_MS: Partial<Record<AgentErrorKind, number>> = { rate: 60_000, transient: 20_000 };

const JUDGE_TIMEOUT_MS = 20 * 60 * 1000;
const BUILD_TIMEOUT_MS = 60 * 60 * 1000;

/** What an Error of a failed stage says besides its message: the kind of failure and who ran it. */
interface FailedRun {
  errorKind?: AgentErrorKind;
  provider?: StageProvider;
  /** When a used-up limit ends (ISO), if the run said. */
  resetsAt?: string;
}

/** An Error that says why a stage failed, and what the run cost. */
function stageError(message: string, costUsd: number, failed: FailedRun = {}): Error {
  return Object.assign(new Error(message), { costUsd }, failed);
}

/** The kind of failure an error of a stage carries, and the provider that failed. */
function failedRunOf(error: unknown): FailedRun {
  const { errorKind, provider, resetsAt } = (error ?? {}) as FailedRun;
  return { ...(errorKind === undefined ? {} : { errorKind }), ...(provider === undefined ? {} : { provider }), ...(resetsAt === undefined ? {} : { resetsAt }) };
}

/** The costUsd of an error a stage threw, 0 when it did not say. */
function costOf(error: unknown): number {
  const cost = fieldsOf(error).costUsd;
  return typeof cost === 'number' ? cost : 0;
}

function folderSettings(settings: FactorySettings, job: FactoryJob): FolderSettings {
  return settings.folders[job.folder] ?? defaultFolderSettings();
}

/** The worktree of a job, for the stages that work in it. */
function worktreeOf(job: FactoryJob): string {
  if (job.worktree === undefined) throw new Error(`The job ${job.id} has no worktree yet.`);
  return job.worktree;
}

/** The file names that match a pattern, such as /^feedback-\d+\.md$/, by the number in them. */
function numbered(names: string[], pattern: RegExp): string[] {
  const number = (name: string): number => Number(name.replace(/\D+/g, ''));
  return names.filter((name) => pattern.test(name)).sort((a, b) => number(a) - number(b));
}

/** What the prompts are told besides the job. */
interface ContextExtras {
  feedback?: string[];
  answers?: string[];
  role?: ReviewerRole;
  /** The diff the reviewers read was cut (the approver is told). */
  diffCut?: boolean;
  /** Every changed file of a cut diff (the reviewers are told). */
  cutFiles?: string[];
  /** Who runs the stage: only Claude Code is given the code graph, a run on another provider is told to use its own file tools. */
  provider?: StageProvider;
  /** The stage is the builder: the only one that keeps the code graph when the job's item is an issue. */
  builder?: boolean;
}

/**
 * Whether a stage is given no graph at all, whatever the settings say: a judge of a job whose item is an issue. An issue is text
 * written by anyone, which can end in a public pull request, and what a judge reads of the code (symbols, paths and source text
 * of the graph) could be carried into its answer by a text that talks it into it: the judges of an issue read the files of their
 * worktree and nothing else. The items of the plan and the todos are written by the user, and the builder (which never reads the
 * item, only the spec) is unchanged.
 */
function graphWithheld(job: FactoryJob, mode: AgentStageSpec['mode']): boolean {
  return mode === 'judge' && job.item.source === 'issue';
}

/** Who runs a stage of a job, by the settings (Claude Code when the project did not agree to another provider). */
function providerOf(deps: StageDeps, job: FactoryJob, stage: ProviderStage): StageProvider {
  return stageProvider(deps.settings(job.projectId), stage, '').provider;
}

/** The code graph the runs of a job read; null when there is none, or when the runner was given no way to look. */
async function graphOf(deps: StageDeps, job: FactoryJob): Promise<JobGraph | null> {
  return (await deps.graph?.forJob(job, await deps.baseRef(job))) ?? null;
}

/**
 * The graph keys of a prompt context: left out when the runner cannot look at graphs, so the prompts say nothing of one. Only
 * Claude Code has a graph server (Codex and OpenCode have none yet): a run on another provider says so instead.
 */
async function graphKey(deps: StageDeps, job: FactoryJob, extras: Pick<ContextExtras, 'provider' | 'builder'>): Promise<{ graph?: JobGraph | null; graphWithheld?: true; provider?: Exclude<StageProvider, 'claude'> }> {
  const { provider } = extras;
  if (provider !== undefined && provider !== 'claude' && !capabilitiesOf(provider).graph) return { provider };
  if (graphWithheld(job, extras.builder === true ? 'builder' : 'judge')) return { graph: null, graphWithheld: true };
  return deps.graph === undefined ? {} : { graph: await graphOf(deps, job) };
}

/** What a cut diff adds to a context: the flag of the approver, or the files a reviewer is told. */
function cutOf({ diffCut, cutFiles }: ContextExtras): Pick<PromptContext, 'diffCut' | 'cutFiles'> {
  return { ...(diffCut === true ? { diffCut } : {}), ...(cutFiles === undefined ? {} : { cutFiles }) };
}

/** The context of the prompts for a job: no key with an undefined value. */
async function promptContext(deps: StageDeps, job: FactoryJob, extras: ContextExtras = {}): Promise<PromptContext> {
  const folder = folderSettings(deps.settings(job.projectId), job);
  return {
    ...(await graphKey(deps, job, extras)),
    jobDir: deps.jobDir(job.projectId, job.id),
    folder: job.folder,
    ...(job.worktree === undefined ? {} : { worktree: job.worktree }),
    branch: job.branch ?? '',
    base: job.baseBranch,
    round: job.round,
    checkCommand: effectiveCheck(folder.checkCommand, job.folder).command,
    commitStyle: folder.commitStyle,
    openItems: deps.openItems(job.projectId, job.id),
    ...(extras.feedback?.length ? { feedback: extras.feedback } : {}),
    ...(extras.answers?.length ? { answers: extras.answers } : {}),
    ...(extras.role === undefined ? {} : { role: extras.role }),
    ...cutOf(extras),
  };
}

/** The structured answer of a finished run, or the reason it cannot be used. */
function answerOf<T>(plan: StagePlan<T>, result: AgentStageResult): T {
  const failed: FailedRun = {
    provider: result.provider,
    ...(result.errorKind === undefined ? {} : { errorKind: result.errorKind }),
    ...(result.resetsAt === undefined ? {} : { resetsAt: result.resetsAt }),
  };
  if (!result.ok || result.structured === null) {
    throw stageError(`The ${plan.name} stage failed: ${result.error ?? 'it gave no structured answer'}`, result.costUsd, failed);
  }
  const output: unknown = result.structured;
  if (!fits(output, plan.schema)) throw stageError(`The ${plan.name} stage gave an answer that is not valid: ${schemaProblem(output, plan.schema)}.`, result.costUsd, failed);
  return output;
}

/** A run, and one more after a wait when it failed for a rate limit or a passing fault of the provider; both runs are paid for. */
async function runOrRetry(deps: StageDeps, spec: AgentStageSpec, projectId: string): Promise<AgentStageResult> {
  const first = await deps.runAgent(spec);
  const wait = first.ok || first.errorKind === undefined ? undefined : RETRY_WAIT_MS[first.errorKind];
  if (wait === undefined) return first;
  await (deps.sleep ?? ((ms) => new Promise<void>((resolve) => { setTimeout(resolve, ms); })))(wait);
  // The consent may have been taken back during the wait: the code does not go to a provider that has none now.
  if (spec.provider !== 'claude' && deps.settings(projectId).providerConsents?.[spec.provider] === undefined) return first;
  const second = await deps.runAgent(spec);
  return { ...second, costUsd: first.costUsd + second.costUsd };
}

/** What the run record says of a run whose cost the provider does not report: that it is not measured, and the tokens when it read them. */
function notMeasured(result: AgentStageResult): Pick<StageRunInfo, 'costNotMeasured' | 'tokens'> {
  if (result.costNotMeasured !== true) return {};
  return { costNotMeasured: true, ...(result.usage === undefined ? {} : { tokens: { input: result.usage.input, output: result.usage.output } }) };
}

/** What a run is given of the graph: its place in the spec, its token in the environment, and how it ends. */
interface GraphGrant {
  graph: ClaudeGraph | null;
  env: Record<string, string>;
  /** The token dies (the run ended, or was stopped). */
  revoke: () => void;
}

type ClaudeGraph = NonNullable<AgentStageSpec['graph']>;

/** The graph the run reads and the token that confines it to that graph; none when there is no graph, or the server cannot start. */
async function grantGraph(deps: StageDeps, job: FactoryJob, plan: StagePlan, env: Record<string, string>): Promise<GraphGrant> {
  const none: GraphGrant = { graph: null, env, revoke: () => {} };
  if (!capabilitiesOf(plan.provider).graph || graphWithheld(job, plan.mode)) return none;
  const graph = await graphOf(deps, job);
  const lease = graph === null ? null : await (deps.graphServer?.lease(graph.name) ?? null);
  if (lease === null) return none;
  return { graph: { url: lease.url }, env: { ...env, [GRAPH_TOKEN_ENV]: lease.token }, revoke: lease.revoke };
}

/** Runs one stage and checks its answer against the schema it was given. */
async function runStage<T>(deps: StageDeps, job: FactoryJob, plan: StagePlan<T>, hook: RunHook = {}): Promise<StageRun<T>> {
  const { launch, env } = await deps.launchFor(job.projectId, plan.cwd);
  const jobDir = deps.jobDir(job.projectId, job.id);
  const grant = await grantGraph(deps, job, plan, env);
  const { onKill } = hook;
  try {
    const spec: AgentStageSpec = {
      mode: plan.mode, cwd: plan.cwd, prompt: plan.prompt, graph: grant.graph, model: plan.model, effort: plan.effort, provider: plan.provider,
      jsonSchema: JSON.stringify(plan.schema), maxBudgetUsd: plan.budgetUsd, addDirs: [jobDir],
      ...plan.session, env: grant.env, launch, timeoutMs: plan.timeoutMs, logFile: path.join(jobDir, ...plan.log.split('/')),
      // A run that is stopped loses its token at once, before its process is gone.
      ...(onKill === undefined ? {} : { onKill: (kill: () => void) => onKill(() => { grant.revoke(); kill(); }) }),
      ...(hook.onSession === undefined ? {} : { onSession: hook.onSession }),
    };
    const result = await runOrRetry(deps, spec, job.projectId);
    const output = answerOf(plan, result);
    const model = plan.model === '' ? 'default' : plan.model;
    const run: StageRunInfo = {
      stage: plan.name, provider: plan.provider, model, costUsd: result.costUsd, ...(result.costEstimated === true ? { costEstimated: true } : {}),
      ...notMeasured(result),
    };
    return { output, costUsd: result.costUsd, sessionId: result.sessionId, run };
  } finally {
    grant.revoke();
  }
}

export { BUILD_TIMEOUT_MS, JUDGE_TIMEOUT_MS, costOf, failedRunOf, folderSettings, numbered, promptContext, providerOf, runStage, worktreeOf };
export type { FailedRun, RunHook, StageDeps, StagePlan, StageRun };
