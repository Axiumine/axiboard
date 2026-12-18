// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// stage-run.ts: what every stage of the software factory shares: the dependencies of the stage runner, the prompt context of
// a job, and the run of one headless Claude stage, which either gives back a checked structured answer or throws an Error
// that says why not (and carries what the run cost in its costUsd).

import path from 'path';
import type { FactoryJob, FactorySettings, FolderSettings, ReviewerRole } from '../../common/factory/types';
import { defaultFolderSettings } from '../../common/factory/settings';
import type { Launch } from '../shell-run';
import type { ClaudeStageSpec } from './claude-args';
import type { runClaudeStage } from './claude-runner';
import { effectiveCheck } from './folder-detect';
import type { createGitOps } from './git-ops';
import type { JobFiles } from './job-files';
import type { intakePrompt } from './prompts';
import { schemaProblem } from './stage-validate';

type ClaudeStageResult = Awaited<ReturnType<typeof runClaudeStage>>;
type PromptContext = Parameters<typeof intakePrompt>[0];

interface StageDeps {
  files: JobFiles;
  /** runClaudeStage bound to its deps. */
  runClaude(spec: ClaudeStageSpec): Promise<ClaudeStageResult>;
  gitOps: ReturnType<typeof createGitOps>;
  settings(projectId: string): FactorySettings;
  /** The shell profile, the env files and CLAUDE_CONFIG_DIR of the project, for a run in `cwd`. */
  launchFor(projectId: string, cwd: string): Promise<{ launch: Launch | null; env: Record<string, string> }>;
  /** What the job's change is measured from (its parent's branch or the base, on the remote when there is one). */
  baseRef(job: FactoryJob): Promise<string>;
  jobDir(projectId: string, jobId: string): string;
  openItems(projectId: string, jobId: string): { key: string; title: string }[];
}

/** What every stage method takes last: a way to hear of the kill function of the run, to stop it. */
interface RunHook {
  onKill?: (kill: () => void) => void;
}

/** One headless run: what it is, where it runs and what it is told. */
interface StagePlan {
  /** For the messages and the log file: intake, build, review-code... */
  name: string;
  /** The live log, relative to the job folder. */
  log: string;
  mode: ClaudeStageSpec['mode'];
  cwd: string;
  prompt: string;
  model: string;
  effort: string;
  schema: Record<string, unknown>;
  budgetUsd: number;
  timeoutMs: number;
  /** A builder: a new conversation, or the one to resume. */
  session?: { sessionId: string } | { resume: string };
}

interface StageRun<T> {
  output: T;
  costUsd: number;
  sessionId: string | null;
}

const JUDGE_TIMEOUT_MS = 20 * 60 * 1000;
const BUILD_TIMEOUT_MS = 60 * 60 * 1000;

/** An Error that says why a stage failed, and what the run cost. */
function stageError(message: string, costUsd: number): Error {
  return Object.assign(new Error(message), { costUsd });
}

/** The costUsd of an error a stage threw, 0 when it did not say. */
function costOf(error: unknown): number {
  const cost = (error as { costUsd?: unknown } | null)?.costUsd;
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
}

/** The context of the prompts for a job: no key with an undefined value. */
function promptContext(deps: StageDeps, job: FactoryJob, extras: ContextExtras = {}): PromptContext {
  const folder = folderSettings(deps.settings(job.projectId), job);
  return {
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
    ...(extras.diffCut === true ? { diffCut: true } : {}),
  };
}

/** The structured answer of a finished run, or the reason it cannot be used. */
function answerOf(plan: StagePlan, result: ClaudeStageResult): Record<string, unknown> {
  if (!result.ok || result.structured === null) {
    throw stageError(`The ${plan.name} stage failed: ${result.error ?? 'it gave no structured answer'}`, result.costUsd);
  }
  const problem = schemaProblem(result.structured, plan.schema);
  if (problem !== null) throw stageError(`The ${plan.name} stage gave an answer that is not valid: ${problem}.`, result.costUsd);
  return result.structured;
}

/** Runs one stage and checks its answer against the schema it was given. */
async function runStage<T>(deps: StageDeps, job: FactoryJob, plan: StagePlan, hook: RunHook = {}): Promise<StageRun<T>> {
  const { launch, env } = await deps.launchFor(job.projectId, plan.cwd);
  const jobDir = deps.jobDir(job.projectId, job.id);
  const spec: ClaudeStageSpec = {
    mode: plan.mode, cwd: plan.cwd, prompt: plan.prompt, model: plan.model, effort: plan.effort,
    jsonSchema: JSON.stringify(plan.schema), maxBudgetUsd: plan.budgetUsd, addDirs: [jobDir],
    ...plan.session, env, launch, timeoutMs: plan.timeoutMs, logFile: path.join(jobDir, ...plan.log.split('/')),
    ...(hook.onKill === undefined ? {} : { onKill: hook.onKill }),
  };
  const result = await deps.runClaude(spec);
  const output = answerOf(plan, result) as T;
  return { output, costUsd: result.costUsd, sessionId: result.sessionId };
}

export { BUILD_TIMEOUT_MS, JUDGE_TIMEOUT_MS, costOf, numbered, promptContext, runStage, worktreeOf };
export type { RunHook, StageDeps, StagePlan, StageRun };
