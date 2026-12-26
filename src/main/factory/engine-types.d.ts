// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of the factory engine: what it is given (EngineDeps) and what it offers (FactoryEngine). The stage
// runner, the sources and the preflight are described here as structural interfaces, so the engine compiles and runs
// against any module of that shape.
import type {
  ApproveOutput,
  BuildOutput,
  GateReport,
  IntakeOutput,
  OpinionOutput,
  ReviewOutput,
  SpecOutput,
} from '../../common/factory/outputs';
import type {
  FactoryAskAnswer,
  FactoryAutonomy,
  FactoryJob,
  FactoryLevel,
  FactorySettings,
  FactorySource,
  FactoryStage,
  FactoryState,
  HumanAction,
  HumanReason,
  QuotaView,
  ProviderStatus,
  RecoveryMove,
  ReviewerRole,
  StageOutcome,
  StageProvider,
  WorkItem,
} from '../../common/factory/types';
import type { FactoryQueue } from '../merge-queue/engine';
import type { AgentStageResult, AgentStageSpec } from './agent-stage';
import type { FactoryGraph } from './graph';
import type { createGitOps } from './git-ops';
import type { createGithub } from './github';
import type { PreflightResult } from './preflight';
import type { JobFiles } from './job-files';
import type { FactoryStore } from './store';

type GitOps = ReturnType<typeof createGitOps>;
type Github = ReturnType<typeof createGithub>;

/** The last argument of every stage: the runner hands over a function that kills the running stage. */
interface StageOpts {
  onKill?: (kill: () => void) => void;
  /** The builder's conversation, named by the provider once it starts (Codex): the engine saves it at once. */
  onSession?: (id: string) => void;
  /** The provider that runs the stage in place of the settings' one, whose quota is used up (engine-fallback.ts). */
  instead?: StageProvider;
  /** What the caps of the job and of the day leave for the stage, in dollars. */
  budgetUsd?: number;
}

/** The screenshots of a change for its UX and UI reviewers, as absolute paths, or why there are none. */
interface Shots {
  files: string[];
  error?: string;
}

/** What the second opinion is told of a job that is about to stop. */
interface StopFacts {
  stage: FactoryStage;
  reason: HumanReason;
  question: string;
  /** What the engine would do instead of asking a person. */
  moves: readonly RecoveryMove[];
  /** What was done after the stops before this one. */
  earlier: string[];
}

/** One run of a stage: who ran it, on which model, and what it cost (an estimate when it is worked out from the tokens). */
interface StageRunInfo {
  stage: string;
  provider: StageProvider;
  model: string;
  costUsd: number;
  costEstimated?: boolean;
  /** The provider reports no cost and no price list gives one (Codex): `costUsd` is 0 as a placeholder, not a measured zero. */
  costNotMeasured?: true;
  /** The tokens of a run that is not measured, when they were read. */
  tokens?: { input: number; output: number };
}

interface StageResult<T> {
  outcome: StageOutcome;
  output: T;
  costUsd: number;
  /** The runs the stage made; the engine writes them on the job. */
  runs?: StageRunInfo[];
}

/** What the engine tells the builder stage about its conversation and its provider. */
interface BuildInput {
  /** The conversation: one the engine chose (Claude Code), the one to resume, or none yet (Codex names its own). */
  sessionId?: string;
  resume: boolean;
  /** A merge is open in the worktree: the files that still have a conflict, for the builder to resolve first. */
  conflict?: string[];
  /** In how many rounds in a row the same failure came back (from 2). */
  repeated?: number;
  feedback?: string;
  /** Who builds, and on which model; the settings say when it is not given. */
  agent?: { provider: StageProvider; model: string };
}

/** createStageRunner of stages.ts. */
interface StageRunner {
  intake(job: FactoryJob, opts?: StageOpts): Promise<StageResult<IntakeOutput>>;
  spec(job: FactoryJob, opts?: StageOpts): Promise<StageResult<SpecOutput>>;
  build(job: FactoryJob, input: BuildInput, opts?: StageOpts): Promise<StageResult<BuildOutput> & { sessionId: string | null }>;
  review(
    job: FactoryJob,
    opts?: StageOpts & { shots?: Shots },
  ): Promise<{
    outcome: StageOutcome;
    outputs: Partial<Record<ReviewerRole, ReviewOutput>>;
    costUsd: number;
    runs?: StageRunInfo[];
  }>;
  approve(job: FactoryJob, opts?: StageOpts): Promise<StageResult<ApproveOutput>>;
  opinion(job: FactoryJob, stop: StopFacts, opts?: StageOpts): Promise<{ output: OpinionOutput; costUsd: number; runs?: StageRunInfo[] }>;
}

/** createSources of sources.ts. */
interface Sources {
  list(projectId: string, source: FactorySource): Promise<WorkItem[]>;
  get(projectId: string, key: string): Promise<WorkItem | null>;
  trustedIssues(projectId: string): Promise<WorkItem[]>;
}

/** `merged-alone` is a merge the engine made itself: the user must learn of it, whatever they chose for notifications from agents. */
type Notice = 'needs-info' | 'needs-human' | 'pr-ready' | 'merged' | 'merged-alone' | 'rejected' | 'paused';

interface EngineDeps {
  store: FactoryStore;
  files: JobFiles;
  sources: Sources;
  stages: StageRunner;
  gitOps: GitOps;
  github: Github;
  /** The merge queue of the projects: a job of a repository whose queue is on lands through it (engine-queue.ts). */
  queue?: FactoryQueue;
  /** owner/repo of the folder's origin, null without a GitHub remote (local mode). */
  repoOf: (folder: string) => Promise<string | null>;
  /** The check command in the job's worktree; `onKill` hears of the function that stops it. */
  runGate: (job: FactoryJob, purpose: 'round' | 'merge' | 'base', opts?: StageOpts) => Promise<{ report: GateReport; log: string }>;
  /** The usage window of the account a provider runs under (Claude Code when no provider is named). */
  quota: { check: (projectId: string, provider?: StageProvider) => Promise<QuotaView> };
  /** The providers other than Claude Code on this computer, as last read (it must not wait: it is read in the background). */
  providerStatus?: () => ProviderStatus;
  preflight: (projectId: string, folder: string) => Promise<PreflightResult>;
  projectIds: () => string[];
  projectName: (projectId: string) => string | null;
  defaultFolder: (projectId: string) => string | null;
  /** The folders (absolute paths) of the project's repositories. */
  projectFolders: (projectId: string) => string[];
  /** projects.planTools().applyOps with by = 'factory'. */
  planOps: (projectId: string, ops: unknown[]) => { ok: true; created: string[] } | { error: string };
  notify: (projectId: string, job: FactoryJob, kind: Notice, text: string) => void;
  /** A notice about the project, not about a job (merging alone was turned on). */
  notifyProject: (projectId: string, text: string) => void;
  /** 'factory-changed'. */
  emit: (projectId: string) => void;
  /** How much is under way, over every project (steps that run, merges that wait for their checks): said each time it changes, so the computer stays awake while it is not 0. */
  onRunning?: (steps: number) => void;
  openSession: (job: FactoryJob) => Promise<{ ok: true } | { error: string }>;
  /** One headless run outside any job (Ask the factory, on Claude Code), in the project's shell profile and account. */
  runAgent: (projectId: string, spec: Omit<AgentStageSpec, 'env' | 'launch'>) => Promise<AgentStageResult>;
  /** The folder's setup command, run in a new worktree; `onKill` hears of the function that stops it. */
  setupWorktree: (job: FactoryJob, opts?: StageOpts) => Promise<{ ok: true } | { error: string }>;
  /** Runs the screenshot command of the folder in the worktree of a job; null when the folder has none. */
  takeShots: (job: FactoryJob, opts?: StageOpts) => Promise<Shots | null>;
  worktreesRoot: string;
  /** The code graph: a removed worktree's graphs go, and a folder may ask for a graph of each job's worktree (graph.ts). */
  graph?: Pick<FactoryGraph, 'forget' | 'indexWorktree'>;
  now: () => Date;
  /** A new session id (UUID). */
  newId: () => string;
  /** Waits `ms` milliseconds (the pull request poll before a merge); a timer when the wiring gives none. */
  sleep?: (ms: number) => Promise<void>;
  /** The load and the free memory of the computer; without it no stage waits for the machine. */
  machine?: () => MachineReading;
  timers?: { setInterval: typeof setInterval; clearInterval: typeof clearInterval };
  log: (message: string) => void;
}

type Done = { ok: true } | { error: string };

/** What a change of the level of autonomy did: the levels it went between, and the jobs `runNow` queued. */
type AutonomyAnswer = { ok: true; autonomy: { from: FactoryAutonomy; to: FactoryAutonomy }; jobs: string[] } | { error: string };

/** The machine the factory runs on, as it is now: the load of the last minute, the cores, the memory a program could take. */
interface MachineReading {
  load: number;
  cpus: number;
  freeMb: number;
}

interface FactoryEngine {
  start(): void;
  stop(): void;
  tick(): Promise<void>;
  state(projectId: string): FactoryState;
  workItems(projectId: string, source: FactorySource): Promise<WorkItem[]>;
  enqueue(
    projectId: string,
    keys: string[],
    opts?: { level?: FactoryLevel; folder?: string },
  ): Promise<{ ok: true; jobs: string[] } | { error: string }>;
  act(projectId: string, jobId: string, action: HumanAction): Promise<Done>;
  pause(projectId: string, on: boolean): void;
  stopAll(projectId: string): void;
  setMark(projectId: string, key: string, on: boolean): void;
  consent(
    projectId: string,
    what: 'enable' | 'autopilot' | 'merge' | 'unprotected',
    typed?: string,
  ): Done;
  /** Sets the level of autonomy (see engine-autonomy.ts). */
  setAutonomy(projectId: string, to: FactoryAutonomy, opts?: { typed?: string; runNow?: boolean }): Promise<AutonomyAnswer>;
  /** Adds a bot's login to the ones whose label starts an issue by itself. */
  trustBot(projectId: string, login: string): Done;
  /** Takes a consent back: its timestamp goes, and what stood on it is switched off. */
  revoke(projectId: string, what: 'enable' | 'autopilot' | 'merge' | 'unprotected'): Done;
  /** The project's consent that its code goes to Codex or OpenCode; taking it back puts the stages of that provider on Claude Code. */
  providerConsent(projectId: string, provider: 'codex' | 'opencode', on: boolean): Done;
  /** Whether the project offers OpenCode (experimental; off until turned on). Turning it off takes its consent back and puts its stages on Claude Code. */
  offerOpencode(projectId: string, on: boolean): Done;
  /** The user looked at the tab: the report starts again from now. */
  seen(projectId: string): void;
  /** Ask the factory: an answer, and at most one action to confirm (never run here). */
  ask(projectId: string, text: string): Promise<FactoryAskAnswer | { error: string }>;
  saveSettings(projectId: string, patch: unknown): { ok: true; settings: FactorySettings } | { error: string };
  readFile(projectId: string, jobId: string, name: string): string | null;
  preflight(projectId: string, folder: string): Promise<PreflightResult>;
  openSession(projectId: string, jobId: string): Promise<Done>;
  onPlanChanged(projectId: string): void;
}

export type {
  AutonomyAnswer,
  BuildInput,
  Done,
  EngineDeps,
  FactoryEngine,
  GitOps,
  Github,
  MachineReading,
  Notice,
  PreflightResult,
  Shots,
  Sources,
  StageOpts,
  StageResult,
  StageRunInfo,
  StageRunner,
  StopFacts,
};
