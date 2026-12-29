// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { LEVEL_LABELS } from './factory-labels';
import type { FactoryAskAnswerDto, FactoryJobDto, FactoryRemoteAction, FactoryStageDto, FactoryStateDto } from './remote/dto-factory';

// What the Factory tab shows of a project's software factory (get-factory-state on the computer) and the requests of its run
// buttons (factory-action). Pure: the tab (components/project/tabs/FactoryTab.tsx) only draws it. The words, the board's columns and
// the costs are the desktop's own (@axiboard/shared/factory-*): one copy of each. The jobs are in jobs-model.ts, a job's screen in
// job-model.ts, the picker of work in queue-model.ts, the marks in mark-model.ts and the Timeline in gantt-model.ts.

const FINAL_STAGES: readonly FactoryStageDto[] = ['merged', 'rejected', 'stopped'];

/** Pause or resume. */
const pauseRequest = (on: boolean): FactoryRemoteAction => ({ op: 'pause', on });

const STOP_ALL: FactoryRemoteAction = { op: 'stop-all' };

/** Whether Stop all has anything to stop: a job that is not final. */
function canStopAll(jobs: readonly FactoryJobDto[]): boolean {
  return jobs.some((job) => !FINAL_STAGES.includes(job.stage));
}

/** What the user confirms before a proposal of Ask the factory is sent: the engine's description of the action, never the judge's label. */
function proposalConfirmation(proposal: NonNullable<FactoryAskAnswerDto['proposal']>): { title: string; message: string } {
  return { title: 'Run this action?', message: proposal.description };
}

/** The factory's own state, in a line: off, paused, or how many jobs run. */
function stateLine(state: Pick<FactoryStateDto, 'enabled' | 'paused' | 'running' | 'concurrency' | 'quota'>): string {
  if (!state.enabled) return 'Off for this project';
  if (state.paused) return 'Paused';
  if (state.quota?.pausedBy === 'quota') return 'Waiting for the usage window';
  if (state.quota?.pausedBy === 'unreadable') return 'Waiting: the usage cannot be read';
  return state.running > 0 ? `Running ${state.running} of ${state.concurrency}` : 'Idle';
}

/** The autopilot, read only: it is switched on the computer. */
const autopilotLine = (autopilot: boolean): string => (autopilot ? 'Autopilot: on' : 'Autopilot: off') + ' (set on the computer)';

export { pauseRequest, STOP_ALL, canStopAll, proposalConfirmation, stateLine, autopilotLine, LEVEL_LABELS };
