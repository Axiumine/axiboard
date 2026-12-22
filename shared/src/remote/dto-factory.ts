// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the phone reads of a project's software factory (get-factory-state, factory-action, ask-factory and the methods
// that go with them): JSON as the desktop sends it (src/main/remote-factory.ts). The shapes the factory shares with the
// desktop (settings, folders, providers, work items) are the ones of shared/src/factory-types.ts, one copy; a job is
// written again here, trimmed, and a desktop test (test/remote-factory-dto.test.js) compares its keys with the
// engine's. A job carries no worktree, no issue text and no output of a command; its error and question have the
// computer's folders taken out. Everything added later is optional, because an older computer sends none of it: the phone draws
// the full tab only when the computer's hello lists `get-factory-work-items` and the state holds `settings`, and otherwise the
// reduced one, which says to update Axiboard on the computer.
import type {
  FactoryModels, FactoryPreflight, FactorySettings, FolderView, ModelAlias, ProviderStatus, QuotaView, ReviewerRole, StageSpan, WorkItem,
} from '../factory-types';

export type FactoryStageDto =
  | 'queued' | 'intake' | 'needs-info' | 'spec' | 'build' | 'gate' | 'review' | 'approve'
  | 'merging' | 'pr-ready' | 'needs-human' | 'merged' | 'rejected' | 'stopped';

export type FactoryLevelDto = 'spec' | 'pr' | 'merge';

/** How far the factory goes alone: manual (stops after the spec), assisted (to the pull request, you start), pr (starts by itself, to the pull request), merge (the full autopilot). */
export type FactoryAutonomyDto = 'manual' | 'assisted' | 'pr' | 'merge';

export type FactoryHumanReasonDto =
  | 'spec-review' | 'blocked' | 'gate' | 'rounds' | 'escalation' | 'merge' | 'error' | 'dependency' | 'safety';

export type FactoryProviderDto = 'claude' | 'codex' | 'opencode';

/** One run of a stage. */
export type FactoryRunDto = {
  stage: string;
  provider: FactoryProviderDto;
  model: string;
  costUsd: number;
  costEstimated?: boolean;
  /** The provider reports no cost (Codex): `costUsd` is 0 as a placeholder, to be shown as "not measured". */
  costNotMeasured?: true;
  /** The tokens of a run that is not measured, when they were read. */
  tokens?: { input: number; output: number };
  at: string;
};

/** One job, as a card of the phone's list. */
export type FactoryJobDto = {
  id: string;
  seq: number;
  /** The work item's one line. */
  title: string;
  source: 'plan' | 'todo' | 'issue';
  /** The issue's page, for an issue. */
  itemUrl?: string;
  stage: FactoryStageDto;
  resumeStage?: FactoryStageDto;
  /** What the job waits for from outside the factory; an older desktop does not say. */
  waitsFor?: 'base' | 'checks' | 'queue';
  level: FactoryLevelDto;
  round: number;
  roundLimit: number;
  /** The work item's key (`plan:<id>`, `todo:<id>`, `issue:<number>`): marks and rows find their job by it. */
  itemKey?: string;
  /** The repository folder the job works in, as the computer names it. */
  folder?: string;
  baseBranch?: string;
  /** The job's branch (`job/<id>`), once it has one. */
  branch?: string;
  /** The reviewers the intake chose, with the Claude model of each. */
  reviewers?: Partial<Record<ReviewerRole, ModelAlias>>;
  /** When the job was in each stage: the Gantt view draws them. */
  stages?: StageSpan[];
  createdAt?: string;
  /** Who runs the builder's session (Claude Code when not set). */
  builderProvider?: FactoryProviderDto;
  /** The builder's Claude Code session, when it started one: it is read like any session of the computer. */
  builderSessionId?: string;
  /** The job still has its worktree: it can be sent feedback for another build. */
  hasWorktree?: boolean;
  risk?: 'low' | 'medium' | 'high';
  gate?: 'PASS' | 'FAIL';
  reviews: Partial<Record<'code' | 'security' | 'ux' | 'ui', 'pending' | 'PASS' | 'CHANGES'>>;
  prNumber?: number;
  prUrl?: string;
  parentJobId?: string;
  /** What the job asks of the user (a question or a decision). */
  question?: string;
  humanReason?: FactoryHumanReasonDto;
  /** The last error of a stage that failed to run, without the computer's folders. */
  error?: string;
  costUsd: number;
  /** Who ran each stage, on which model, and what it cost (an estimate when worked out from tokens). */
  runs?: FactoryRunDto[];
  /** A stage of the job is running now. */
  active: boolean;
  updatedAt: string;
  endedAt?: string;
};

export type FactoryReportEntryDto = { jobId: string; title: string };

/** What happened since the user last looked at the Factory tab, on the computer or on a phone. */
export type FactoryReportDto = {
  since: string;
  merged: FactoryReportEntryDto[];
  prReady: FactoryReportEntryDto[];
  needsYou: FactoryReportEntryDto[];
  stopped: (FactoryReportEntryDto & { why: string })[];
  decided: (FactoryReportEntryDto & { decision: string })[];
  /** Jobs that were about to stop and went on by a second opinion. */
  recovered?: (FactoryReportEntryDto & { why: string })[];
  measures?: { jobs: number; rounds: number; interventions: number; costUsd?: number };
};

export type FactoryQuotaDto = {
  sessionPercent: number | null;
  weekPercent: number | null;
  resetsAt: string | null;
  pausedBy: 'quota' | 'unreadable' | null;
};

/**
 * The state a computer that lets the phone run the factory adds to the reduced one: the whole settings (no secret is in them:
 * the OpenRouter key is kept apart and never sent), the folders with what the factory found in them, what the computer has of
 * each provider, the marks and the machine. A phone that finds `settings` in the state draws the full tab.
 */
export type FactoryFullStateDto = {
  settings: FactorySettings;
  /** Work item keys marked for the factory. */
  marks: string[];
  /** The folder a job works on when its item names none (found by itself unless the settings set it). */
  defaultFolder: string | null;
  /** The project's repository folders, with their base branch and check command. */
  folders: FolderView[];
  providers?: ProviderStatus;
  /** What the quota of a provider other than Claude Code reads, when it has one to read. */
  providerQuota?: Partial<Record<FactoryProviderDto, QuotaView>>;
  /** The machine's load and free memory, as the engine last read them. */
  resources?: { load: number; cpus: number; freeMb: number };
  /** The computer's system (`darwin`, `win32`, `linux`): where the factory needs Axiboard open to work alone, a phone says so. */
  platform?: string;
};

/** A project's factory: the settings the phone shows (read only), the jobs and the report. */
export type FactoryStateDto = {
  projectId: string;
  /** Changes whenever anything in the state does: a screen can tell a stale view from a fresh one. */
  rev: string;
  /** The user turned the factory on for this project, on the computer or from a paired phone. */
  enabled: boolean;
  level: FactoryLevelDto;
  /** The level of autonomy; a phone changes it as the Factory tab does, with the same confirmations and the engine's own limits. */
  autonomy?: FactoryAutonomyDto;
  /** No new stage starts. */
  paused: boolean;
  /** No new stage starts because the computer is busy (CPU or memory), or the dollars of the day are spent. */
  waitingFor?: 'resources' | 'budget';
  /** What the stages of today cost so far, in dollars, when the day has a cap. */
  spentToday?: number;
  /** The autopilot picks up plan items and todos by itself; it is switched on with its consent (the autopilot's own, or the merge consent at the level that merges). */
  autopilot: boolean;
  running: number;
  concurrency: number;
  startedToday: number;
  dailyJobs: number;
  /** Jobs of the project merged so far. Optional, and no level waits for it: a phone of 1.19.0 or older never read it, and a newer one may leave it out. */
  mergedCount?: number;
  /** A provider that takes no new stage for now (its quota is used up, or it needs a login), and until when. */
  providerPause?: Partial<Record<FactoryProviderDto, { reason: string; until?: string }>>;
  quota: FactoryQuotaDto | null;
  jobs: FactoryJobDto[];
  report?: FactoryReportDto;
} & Partial<FactoryFullStateDto>;

/** The consents of a project's factory: each is a timestamp the engine alone writes, and the two typed ones ask for the project's name. */
export type FactoryConsentWhat = 'enable' | 'autopilot' | 'merge' | 'unprotected';

/**
 * What the phone may ask of the factory: what the Factory tab of the desktop asks, with the limits of the engine (the project's
 * name typed for merging alone, a protected base branch, never Axiboard's own repository), which hold here as there.
 * Only `open-session` stays on the computer: the builder's session is read on the phone, among the sessions.
 */
export type FactoryRemoteAction =
  | { op: 'job'; jobId: string; action: FactoryJobActionDto; /** The stage the phone saw: refused when the job has moved on. */ stage?: FactoryStageDto }
  | { op: 'pause'; on: boolean }
  | { op: 'stop-all' }
  | { op: 'mark'; key: string; on: boolean }
  /**
   * `from` is the level the phone saw: the computer refuses when it is at another one. A phone that names none (an older phone,
   * which steps down only) is refused when the change is a raise. Going up to `merge` names the project's name.
   */
  | { op: 'autonomy'; from?: FactoryAutonomyDto; to: FactoryAutonomyDto; typed?: string; /** Queue the marked work at once. */ runNow?: boolean }
  /** Without `level`, a project that merges alone queues to the pull request (an older phone never named one); `folder` is one of the project's. */
  | { op: 'enqueue'; keys: string[]; level?: FactoryLevelDto; folder?: string }
  | { op: 'consent'; what: FactoryConsentWhat; /** The project's name, for the two typed consents. */ typed?: string }
  | { op: 'revoke'; what: FactoryConsentWhat }
  /** The project's consent that its code goes to Codex or OpenCode; an older phone sends `on: false` only. */
  | { op: 'provider-consent'; provider: 'codex' | 'opencode'; on: boolean }
  /** The project offers OpenCode (experimental), or stops: turning it off takes its consent back. */
  | { op: 'opencode-offered'; on: boolean }
  /** The OpenRouter key, kept encrypted by the computer for every project; `null` forgets it. It is never sent back. */
  | { op: 'provider-key'; provider: 'openrouter'; key: string | null }
  /** A bot whose label may start an issue by itself, learned from an issue it labeled. */
  | { op: 'trust-bot'; login: string }
  /** The user looked at the tab: the report starts again from now. */
  | { op: 'seen' };

export type FactoryJobActionDto =
  | { op: 'answer'; text: string }
  | { op: 'feedback'; text: string }
  | { op: 'approve-spec' }
  | { op: 'retry' }
  | { op: 'reject'; reason: string }
  | { op: 'stop' };

export type FactoryActionAnswer = { ok: true; jobs?: string[]; autonomy?: { from: FactoryAutonomyDto; to: FactoryAutonomyDto } } | { error: string };

/** A work item as the phone lists it: the engine's, without its text (a phase's items, an issue's body), which stages read and the phone does not need. */
export type FactoryWorkItemDto = Omit<WorkItem, 'body'>;

/**
 * The fields of the settings a phone may save: the ones of the Factory tab's form, never a consent, the level of autonomy or the
 * pause (those have their own ops). The engine fits every number to its limits and answers with the settings it kept.
 */
export type FactorySettingsPatchDto = Partial<Pick<
  FactorySettings,
  'defaultFolder' | 'folders' | 'issueLabel' | 'trustedBots' | 'concurrency' | 'maxConcurrency' | 'resources' | 'gantt' | 'maxRounds' | 'dailyJobs'
  | 'quotaPausePercent' | 'runWithoutQuota' | 'hours' | 'models' | 'providers' | 'providerModels' | 'budgets'
>>;

export type FactorySaveAnswer = { ok: true; settings: FactorySettings } | { error: string };

/** The files of a job, and the text of the one asked for. A text that is too long comes cut (`truncated`). */
export type FactoryJobFileDto = { names: string[]; text: string | null; truncated?: true };

/** How a job file is read: only its last `tail` characters (from the next line), for a log that grows. */
export type FactoryJobFileOptions = { tail?: number };

export type FactoryPreflightDto = FactoryPreflight;
export type FactoryModelsDto = FactoryModels;

/**
 * What Ask the factory answers: words, and at most one action to confirm. The `label` is the judge's own words, written after
 * reading texts that strangers wrote: it is only a label. The `description` is written by the engine from the action itself, and
 * it is what the user must read and confirm before the action is sent.
 */
export type FactoryAskAnswerDto = { answer: string; proposal: { label: string; description: string; action: unknown } | null };
