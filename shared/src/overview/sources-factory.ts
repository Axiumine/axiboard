// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sources-factory.ts — what the source of the project's software factory answers: its jobs, how it goes on, and what it
// did since the user last looked at the Factory tab.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { FactoryAutonomy, FactoryState, QuotaView } from '../factory-types';
import type { FactoryJobDto, FactoryReportDto } from '../remote/dto-factory';

/** A job that is not over, as a phone reads it, with what the widgets need of its runs and of its words. */
type OpenJob = Omit<FactoryJobDto, 'question' | 'error' | 'runs' | 'stages'> & {
  /** Whether it is in one of the stages that take a slot. */
  isRunning: boolean;
  /** Since when it is in its stage; null when that was not kept. */
  since: number | null;
  /** The first lines of what it asks, or of the error it stopped at; empty when there are none. */
  asks: string;
  /** Some of its runs were on a provider that reports no cost: `costUsd` is without them. */
  hasUnmeasured: boolean;
};

/** A job that is over, and since when. */
type EndedJob = Pick<FactoryJobDto, 'id' | 'title' | 'prNumber' | 'prUrl' | 'folder'> & { stage: 'merged' | 'rejected' | 'stopped'; at: number };

/** A column of the board, how many jobs are in it, those that are over too, and the first of them in the order of the tab. */
type BoardCount = { key: string; label: string; count: number; first: { id: string; title: string }[] };

type FactorySource = {
  board: BoardCount[];
  jobs: OpenJob[];
  /** The last ones that ended, the latest first. */
  ended: EndedJob[];
  /** Null when nothing happened since the user last looked. */
  report: FactoryReportDto | null;
  autonomy: FactoryAutonomy;
  paused: boolean;
  /** Why, when the factory paused by itself. */
  pausedWhy?: string;
  /** Why no new stage starts, besides a pause. */
  quota: QuotaView | null;
  waitingFor?: NonNullable<FactoryState['waitingFor']>;
  resources?: NonNullable<FactoryState['resources']>;
  running: number;
  concurrency: number;
  today: {
    /** The jobs that started, and how many may in a day. */
    started: number;
    most: number;
    /** In dollars; null when the day has no cap. `unmeasured`: the runs that are not in it, as their provider reports no cost. */
    spending: { usd: number; cap: number; unmeasured: number } | null;
    /** The next midnight of the computer: from then on none of this is of today. */
    until: number;
  };
};

export type { BoardCount, EndedJob, FactorySource, OpenJob };
