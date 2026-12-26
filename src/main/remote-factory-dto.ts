// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's factory as a paired phone reads it (shared/src/remote/dto-factory.ts): the engine's own state minus
// what a phone has no use for and must not get: the job's worktree, the issue's full text and the dependencies the
// intake found. The settings, the folders, the providers and the marks go whole (no secret is in them). JOB_FIELDS says,
// for each field of a job, which fields of the DTO it becomes; the types make the table complete, and
// test/remote-factory-dto.test.js checks it against both files.
import { createHash } from 'node:crypto';
import type { FactoryJobView, FactorySettings, FactoryState } from '../common/factory/types';
import { withoutPaths } from './factory/engine-text';
import type { FactoryJobDto, FactoryStateDto } from '../../shared/src/remote/dto-factory';

const MAX_QUESTION = 4000;
const MAX_ERROR = 600;

/** Every field of a job, and the DTO fields made from it; none for the ones a phone does not get. */
const JOB_FIELDS: Record<keyof FactoryJobView, readonly (keyof FactoryJobDto)[]> = {
  id: ['id'],
  projectId: [],
  seq: ['seq'],
  item: ['title', 'source', 'itemUrl', 'itemKey'],
  folder: ['folder'],
  stage: ['stage'],
  resumeStage: ['resumeStage'],
  waitsFor: ['waitsFor'],
  recovery: [],
  level: ['level'],
  round: ['round'],
  roundLimit: ['roundLimit'],
  risk: ['risk'],
  surfaces: [],
  reviewers: ['reviewers'],
  reviews: ['reviews'],
  gate: ['gate'],
  baseBranch: ['baseBranch'],
  branch: ['branch'],
  worktree: ['hasWorktree'],
  parentJobId: ['parentJobId'],
  dependsOn: [],
  touches: [],
  builderProvider: ['builderProvider'],
  runs: ['runs'],
  stages: ['stages'],
  pr: ['prNumber', 'prUrl'],
  builderSessionId: ['builderSessionId'],
  builderBaseline: [],
  question: ['question'],
  humanReason: ['humanReason'],
  error: ['error'],
  costUsd: ['costUsd'],
  createdAt: ['createdAt'],
  startedAt: [],
  updatedAt: ['updatedAt'],
  endedAt: ['endedAt'],
  active: ['active'],
};

// A type check only: it fails to compile while a field of the DTO is made from no field of a job.
type Made = (typeof JOB_FIELDS)[keyof typeof JOB_FIELDS][number];
const everyFieldMade: [keyof FactoryJobDto] extends [Made] ? true : false = true;
// eslint-disable-next-line sonarjs/void-use, @typescript-eslint/no-meaningless-void-operator -- read, so that noUnusedLocals stays quiet
void everyFieldMade;

/** A DTO as it is put together: an optional field may still hold undefined. */
type Built<T> = { [K in keyof T]: object extends Pick<T, K> ? T[K] | undefined : T[K] };

/** The object without its undefined values (what an optional field of the DTO means). */
function compact<T>(value: Built<T>): T;
function compact(value: object): object {
  return Object.fromEntries(Object.entries(value).filter(([, v]: [string, unknown]) => v !== undefined));
}

/** A folder as git prints it on any system: with the slashes it was given, with forward slashes and with backslashes. */
const spellings = (dir: string): string[] => [...new Set([dir, dir.replaceAll('\\', '/'), dir.replaceAll('/', '\\')])];

/**
 * A text (an error, a question: git and gh errors reach both) without the computer's folders, cut to `max` characters: the
 * job's own folders become `<folder>`, whatever the slashes, and any other path of the computer becomes `[path]`.
 */
function plainText(text: string, job: FactoryJobView, max: number): string {
  let plain = text;
  for (const dir of [job.worktree, job.folder]) if (dir) for (const form of spellings(dir)) plain = plain.split(form).join('<folder>');
  return withoutPaths(plain).slice(0, max);
}

/** What the engine reports of a provider's pause, with no path in the reason (it is the provider's own error text). */
function pauseOf(pause: FactoryState['providerPause']): FactoryState['providerPause'] {
  if (pause === undefined) return undefined;
  return Object.fromEntries(Object.entries(pause).map(([provider, one]) => [provider, { ...one, reason: withoutPaths(one.reason) }]));
}

/** The report with no path in the why of a stopped job (it is the job's question). */
function reportOf(report: FactoryState['report']): FactoryState['report'] {
  if (report === undefined) return undefined;
  const plain = <T extends { why: string }>(entries: T[]): T[] => entries.map((entry) => ({ ...entry, why: withoutPaths(entry.why) }));
  return { ...report, stopped: plain(report.stopped), ...(report.recovered === undefined ? {} : { recovered: plain(report.recovered) }) };
}

/** The settings with no path in the sentence the engine wrote for the pause (it can name the provider's own error). */
function settingsOf(settings: FactorySettings): FactorySettings {
  return settings.pausedWhy === undefined ? settings : { ...settings, pausedWhy: withoutPaths(settings.pausedWhy) };
}

function toJobDto(job: FactoryJobView): FactoryJobDto {
  return compact<FactoryJobDto>({
    id: job.id,
    seq: job.seq,
    title: job.item.title,
    source: job.item.source,
    itemUrl: job.item.url,
    itemKey: job.item.key,
    folder: job.folder,
    baseBranch: job.baseBranch,
    branch: job.branch,
    reviewers: job.reviewers,
    stages: job.stages,
    createdAt: job.createdAt,
    builderProvider: job.builderProvider,
    builderSessionId: job.builderSessionId,
    hasWorktree: job.worktree !== undefined,
    stage: job.stage,
    resumeStage: job.resumeStage,
    waitsFor: job.waitsFor,
    level: job.level,
    round: job.round,
    roundLimit: job.roundLimit,
    risk: job.risk,
    gate: job.gate,
    reviews: job.reviews,
    prNumber: job.pr?.number,
    prUrl: job.pr?.url,
    parentJobId: job.parentJobId,
    question: job.question === undefined ? undefined : plainText(job.question, job, MAX_QUESTION),
    humanReason: job.humanReason,
    error: job.error === undefined ? undefined : plainText(job.error, job, MAX_ERROR),
    costUsd: job.costUsd,
    runs: job.runs,
    active: job.active,
    updatedAt: job.updatedAt,
    endedAt: job.endedAt,
  });
}

/** The state a phone reads, with `rev`: a short hash of everything in it. */
function toStateDto(state: FactoryState): FactoryStateDto {
  const { settings } = state;
  const body = compact<Omit<FactoryStateDto, 'rev'>>({
    projectId: state.projectId,
    enabled: settings.enabled,
    level: settings.level,
    autonomy: settings.autonomy,
    paused: state.paused,
    waitingFor: state.waitingFor,
    spentToday: state.spentToday,
    autopilot: settings.autopilot,
    running: state.running,
    concurrency: settings.concurrency,
    startedToday: state.startedToday,
    dailyJobs: settings.dailyJobs,
    mergedCount: state.mergedCount,
    providerPause: pauseOf(state.providerPause),
    quota: state.quota,
    jobs: state.jobs.map(toJobDto),
    report: reportOf(state.report),
    settings: settingsOf(settings),
    marks: state.marks,
    defaultFolder: state.defaultFolder ?? null,
    folders: state.folders ?? [],
    providers: state.providers,
    providerQuota: state.providerQuota,
    resources: state.resources,
    platform: process.platform,
  });
  // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- tells one state from the next, not a security use
  const rev = createHash('sha1').update(JSON.stringify(body)).digest('hex').slice(0, 12);
  return { ...body, rev };
}

export { JOB_FIELDS, toJobDto, toStateDto };
