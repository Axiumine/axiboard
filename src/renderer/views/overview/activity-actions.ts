// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the widgets of the Activity tab: a signal in that tab, the place where the activity is turned on, and a
// review of the harness.
import { ACTIVITY_OFF } from '../../../../shared/src/overview/activity-off';
import { openStartedSession } from '../activity/open-session';
import { wantSignal } from '../activity/wanted-signal';
import { done, showTab, whileHere, type Handlers, type Run } from './action-run';
import { readSourcesAgain } from './use-sources';

/** A project can have no Activity tab, also while its actions are counted: it would open, and close at once. */
export async function showActivity(run: Run, prepare?: () => void): Promise<boolean> {
  const settings = await whileHere(run, window.api.getActivitySettings(run.project.id));
  if (!('error' in settings)) {
    if (!settings.index) throw new Error(`${ACTIVITY_OFF.index}: it is turned on in the project's settings.`);
    if (!settings.view) throw new Error("The Activity tab is hidden for this project: it is shown again in the project's settings.");
  }
  return showTab(run, 'activity', prepare);
}

/** The activity is turned on in the project's settings: they open at that part. */
export async function showActivitySettings(run: Run): Promise<void> {
  if (await showTab(run, 'settings')) document.getElementById('ws-set-activity')?.scrollIntoView({ block: 'center' });
}

/** It starts also when the user leaves meanwhile, and then it does not take the place of what they are at. */
async function review({ project, sources, isHere }: Run): Promise<void> {
  const answer = await window.api.reviewActivity(project.id);
  done(answer, 'The review could not start.');
  if ('sessionId' in answer && isHere()) openStartedSession(answer.sessionId);
  await readSourcesAgain(project.id, sources);
}

export const ACTIVITY_ACTIONS = {
  'open-signal': ({ kind, subject }, run) =>
    showActivity(run, () => {
      wantSignal(run.project.id, { kind, subject });
    }),
  'review-activity': (_, run) => review(run),
} satisfies Partial<Handlers>;
