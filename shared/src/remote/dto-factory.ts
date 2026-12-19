// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the phone reads of a project's software factory (get-factory-state, factory-action, ask-factory): JSON
// as the desktop sends it (src/main/remote-factory.ts). The desktop's own types (src/common/factory/types.d.ts)
// are not importable here, so the parts the phone needs are written again, and a desktop test
// (test/remote-factory-dto.test.js) compares their keys. A job carries no folder, worktree, session id or issue
// text: nothing a phone could use to reach a path of the computer. Everything added later is optional.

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
  level: FactoryLevelDto;
  round: number;
  roundLimit: number;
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

/** What happened since the user last looked at the Factory tab on the computer. */
export type FactoryReportDto = {
  since: string;
  merged: FactoryReportEntryDto[];
  prReady: FactoryReportEntryDto[];
  needsYou: FactoryReportEntryDto[];
  stopped: (FactoryReportEntryDto & { why: string })[];
  decided: (FactoryReportEntryDto & { decision: string })[];
};

export type FactoryQuotaDto = {
  sessionPercent: number | null;
  weekPercent: number | null;
  resetsAt: string | null;
  pausedBy: 'quota' | 'unreadable' | null;
};

/** A project's factory: the settings the phone shows (read only), the jobs and the report. */
export type FactoryStateDto = {
  projectId: string;
  /** Changes whenever anything in the state does: a screen can tell a stale view from a fresh one. */
  rev: string;
  /** The user turned the factory on for this project, on the computer. */
  enabled: boolean;
  level: FactoryLevelDto;
  /** The level of autonomy; a phone may only lower it. */
  autonomy?: FactoryAutonomyDto;
  /** No new stage starts. */
  paused: boolean;
  /** No new stage starts because the computer is busy (CPU or memory). */
  waitingFor?: 'resources';
  /** The autopilot picks up plan items and todos by itself; it is switched on the computer only. */
  autopilot: boolean;
  running: number;
  concurrency: number;
  startedToday: number;
  dailyJobs: number;
  mergedCount?: number;
  /** A provider that takes no new stage for now (its quota is used up, or it needs a login), and until when. */
  providerPause?: Partial<Record<FactoryProviderDto, { reason: string; until?: string }>>;
  quota: FactoryQuotaDto | null;
  jobs: FactoryJobDto[];
  report?: FactoryReportDto;
};

/** What the phone may ask of the factory: never a consent, a setting or a higher level of autonomy. */
export type FactoryRemoteAction =
  | { op: 'job'; jobId: string; action: FactoryJobActionDto; /** The stage the phone saw: refused when the job has moved on. */ stage?: FactoryStageDto }
  | { op: 'pause'; on: boolean }
  | { op: 'stop-all' }
  | { op: 'mark'; key: string; on: boolean }
  /** Lowers the level of autonomy; raising it is the computer's decision. */
  | { op: 'autonomy'; to: 'manual' | 'assisted' }
  /** Never 'merge': merging alone is the computer's decision. */
  | { op: 'enqueue'; keys: string[]; level?: 'spec' | 'pr' }
  /** Takes back the project's consent that its code goes to Codex or OpenCode; giving it is the computer's decision. */
  | { op: 'provider-consent'; provider: 'codex' | 'opencode'; on: false };

export type FactoryJobActionDto =
  | { op: 'answer'; text: string }
  | { op: 'feedback'; text: string }
  | { op: 'approve-spec' }
  | { op: 'retry' }
  | { op: 'reject'; reason: string }
  | { op: 'stop' };

export type FactoryActionAnswer = { ok: true; jobs?: string[] } | { error: string };

/**
 * What Ask the factory answers: words, and at most one action to confirm. The `label` is the judge's own words, written after
 * reading texts that strangers wrote: it is only a label. The `description` is written by the engine from the action itself, and
 * it is what the user must read and confirm before the action is sent.
 */
export type FactoryAskAnswerDto = { answer: string; proposal: { label: string; description: string; action: unknown } | null };
