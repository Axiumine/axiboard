// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The job the user asked to see before the Factory tab was open (the banner of a pull request: "Open the job"):
// the tab reads it when it starts and opens that job's panel. Or, from a widget of the Overview, the place in the inbox where
// a job asks for them: its entry opens there and comes into sight.
import type { AskPlace } from '../../../../shared/src/factory-job-actions';
import { forgetTabState, keepTabState } from './tab-state';

/** What the tab keeps of the user's doing (tab-state.ts), by its keys. */
export const DRAWER = 'drawer';
export const modeKey = (jobId: string): string => `row:${jobId}:mode`;

const asked = new Map<string, { jobId: string; at: AskPlace }>();
const wanted = new Map<string, string>();

/** Ask the Factory tab of `projectId` to open the panel of `jobId` when it shows. */
export function wantJob(projectId: string, jobId: string): void {
  wanted.set(projectId, jobId);
}

/** The job wanted for `projectId`, or null. */
export function wantedJob(projectId: string): string | null {
  return wanted.get(projectId) ?? null;
}

/** The tab opened the job: forget it. */
export function forgetWantedJob(projectId: string): void {
  wanted.delete(projectId);
}

/** Ask the Factory tab of `projectId` to show, when it is drawn, the entry of `jobId` in the inbox: ready for the answer, or with its spec open. */
export function wantAsk(projectId: string, jobId: string, at: AskPlace): void {
  if (at === 'answer') keepTabState(projectId, modeKey(jobId), 'answer');
  // The panel of another job has nothing to do with it.
  forgetTabState(projectId, DRAWER);
  forgetWantedJob(projectId);
  asked.set(projectId, { jobId, at });
}

/** What is asked of the entry of `jobId`, until it is forgotten. */
export function wantedAsk(projectId: string, jobId: string): AskPlace | null {
  const ask = asked.get(projectId);
  return ask?.jobId === jobId ? ask.at : null;
}

export function forgetWantedAsk(projectId: string): void {
  asked.delete(projectId);
}
