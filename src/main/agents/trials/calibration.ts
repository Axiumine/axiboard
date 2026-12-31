// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The calibration of a reviewer: each diff of samples.ts is asked about twice, with the planted error and as it is.

import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { reviewQuestion, reviewRow } from './questions';
import type { Sample } from './samples';
import { ask, type Place, type TrialMachine } from './session';
import type { CalibrationHead, TrialStore } from './store';

export interface CalibrationDeps {
  store: TrialStore;
  machine: TrialMachine;
  changed(profileId: string): void;
}

export interface CalibrationJob {
  head: CalibrationHead;
  reviewer: AgentProfile;
  samples: readonly Sample[];
}

export async function runCalibration(deps: CalibrationDeps, { head, reviewer, samples }: CalibrationJob, signal: AbortSignal): Promise<CalibrationHead> {
  const { cli, model, effort, instructions, claudeConfigDir } = reviewer;
  const place: Place = { projectId: head.projectId, folder: head.folder, claudeConfigDir };
  const questions = samples.flatMap((sample) => [
    { sample, planted: sample.planted, diff: sample.planted.diff },
    { sample, planted: null, diff: sample.diff },
  ]);
  for (const { sample, planted, diff } of questions) {
    if (signal.aborted) return { ...head, state: 'cancelled' };
    const answer = await ask(deps.machine, { cli, model, effort, ...reviewQuestion(instructions, diff), systemInFile: true }, place, signal);
    deps.store.addResult(head, head.projectId, reviewRow(answer, sample, planted));
    head.done += 1;
    deps.store.saveRun('calibration', head);
    deps.changed(reviewer.id);
  }
  return { ...head, state: 'done' };
}
