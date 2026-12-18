// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The job the user asked to see before the Factory tab was open (the banner of a pull request: "Open the job"):
// the tab reads it when it starts and opens that job's panel.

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
