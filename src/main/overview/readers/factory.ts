// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project's software factory: its state as a phone reads it (remote-factory-dto.ts), which has no path of the computer
// in what the agents wrote, and of that only what the widgets show. To read it starts no stage and marks nothing as seen.
import { clipReason, columnsOf, FINAL_STAGES } from '../../../../shared/src/factory-board-model';
import { rulesOf } from '../../../../shared/src/factory-rules';
import type { EndedJob, FactorySource, OpenJob } from '../../../../shared/src/overview/sources-factory';
import type { FactoryJobDto, FactoryReportDto, FactoryStateDto } from '../../../../shared/src/remote/dto-factory';
import { autonomyOfSettings } from '../../../common/factory/settings';
import { RUNNING_STAGES } from '../../../common/factory/transitions';
import type { FactorySettings, FactoryState } from '../../../common/factory/types';
import { present } from '../../../common/present';
import { dayAfter, startOfDay } from '../../../common/schedule-calendar';
import { toStateDto } from '../../remote-factory-dto';
import { firstLines } from '../first-lines';
import type { SourceReader } from '../reading';

const OFF = 'The software factory is off for this project';

function openJob({ question, error, runs = [], stages = [], ...job }: FactoryJobDto): OpenJob {
  const last = stages.at(-1);
  return {
    ...job,
    isRunning: RUNNING_STAGES.has(job.stage),
    since: last?.stage === job.stage ? Date.parse(last.startedAt) || null : null,
    asks: firstLines(question ?? error ?? ''),
    hasUnmeasured: runs.some(({ costNotMeasured }) => costNotMeasured === true),
  };
}

/** The ended jobs that are told: more than a card has room for. */
const MOST_ENDED = 50;

/** One that ended before the app kept when is told by its last change. */
function endedJobs(jobs: readonly FactoryJobDto[]): EndedJob[] {
  return jobs
    .flatMap(({ id, title, stage, prNumber, prUrl, folder, endedAt, updatedAt }): EndedJob[] => {
      if (stage !== 'merged' && stage !== 'rejected' && stage !== 'stopped') return [];
      return [{ id, title, stage, at: Date.parse(endedAt ?? updatedAt) || 0, ...(prNumber !== undefined && { prNumber }), ...(prUrl !== undefined && { prUrl }), ...(folder !== undefined && { folder }) }];
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, MOST_ENDED);
}

/** A reason is what an agent or a program wrote: a line of it is enough. */
const oneLine = (text: string): string => clipReason(firstLines(text));

function plainReport({ stopped, decided, recovered, ...report }: FactoryReportDto): FactoryReportDto {
  return {
    ...report,
    stopped: stopped.map((row) => ({ ...row, why: oneLine(row.why) })),
    decided: decided.map((row) => ({ ...row, decision: oneLine(row.decision) })),
    ...(recovered && { recovered: recovered.map((row) => ({ ...row, why: oneLine(row.why) })) }),
  };
}

/** The stages run today by a provider that reports no cost. */
const unmeasuredSince = (jobs: readonly FactoryJobDto[], from: number): number => jobs.flatMap(({ runs = [] }) => runs).filter(({ costNotMeasured, at }) => costNotMeasured === true && Date.parse(at) >= from).length;

function todayOf({ jobs, startedToday, dailyJobs, spentToday }: FactoryStateDto, settings: FactorySettings, now: number): FactorySource['today'] {
  const from = startOfDay(now);
  const cap = rulesOf(settings).dayBudgetUsd;
  return {
    started: startedToday,
    most: dailyJobs,
    until: dayAfter(from),
    spending: cap > 0 && spentToday !== undefined ? { usd: spentToday, cap, unmeasured: unmeasuredSince(jobs, from) } : null,
  };
}

/** The jobs of a column of the board that are told by name: more than a card has room for. */
const FIRST_JOBS = 12;

function factoryOf(state: FactoryState, now: number): FactorySource {
  const { settings } = state;
  const plain = toStateDto(state);
  const { jobs, report, paused, quota, waitingFor, resources, running, concurrency } = plain;
  const { pausedWhy } = present(plain.settings, 'settings of the factory');
  return {
    board: columnsOf(jobs).map(({ key, label, jobs: all }) => ({ key, label, count: all.length, first: all.slice(0, FIRST_JOBS).map(({ id, title }) => ({ id, title })) })),
    jobs: jobs.filter(({ stage }) => !FINAL_STAGES.includes(stage)).map(openJob),
    ended: endedJobs(jobs),
    report: report ? plainReport(report) : null,
    autonomy: autonomyOfSettings(settings),
    paused,
    quota,
    running,
    concurrency,
    ...(pausedWhy && { pausedWhy: oneLine(pausedWhy) }),
    ...(waitingFor && { waitingFor }),
    ...(resources && { resources }),
    today: todayOf(plain, settings, now),
  };
}

export interface FactoryReaderDeps {
  /** As it is saved: while it is off nothing is asked of the factory, which would look at the folders and at the CLIs. */
  isOn: (projectId: string) => boolean;
}

export function factoryReader({ isOn }: FactoryReaderDeps): SourceReader<FactorySource, 'now'> {
  return {
    kind: 'now',
    events: ['factory-changed'],
    async read({ id }, { ask, now }) {
      if (!isOn(id)) return { off: OFF, act: { label: 'Turn on', action: { op: 'turn-on', what: 'factory' } } };
      return { value: factoryOf(await ask<FactoryState>('get-factory-state', id), now()) };
    },
  };
}
