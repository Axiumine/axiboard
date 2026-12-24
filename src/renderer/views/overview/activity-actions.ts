// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the widgets of the Activity tab: a signal in that tab, the place where the activity is turned on, and a
// review of the harness.
import { ACTIVITY_OFF } from '../../../../shared/src/overview/activity-off';
import type { Action } from '../../../../shared/src/overview/types';
import { openStartedSession } from '../activity/open-session';
import { wantSignal } from '../activity/wanted-signal';
import { done, showTab, type Handlers, type Run } from './action-run';
import { readSourcesAgain } from './use-sources';

/** A project can have no Activity tab, also while its actions are counted: it would open, and close at once. */
export async function showActivity(run: Run, prepare?: () => void): Promise<boolean> {
  const settings = await window.api.getActivitySettings(run.project.id);
  if (!('error' in settings)) {
    if (!settings.index) throw new Error(`${ACTIVITY_OFF.index}: it is turned on in the project's settings.`);
    if (!settings.view) throw new Error("The Activity tab is hidden for this project: it is shown again in the project's settings.");
  }
  return showTab(run, 'activity', prepare);
}

/** It turns nothing on: it opens the settings where the user does. */
async function turnOn({ what }: Extract<Action, { op: 'turn-on' }>, run: Run): Promise<void> {
  if (what !== 'activity') throw new Error('This cannot be turned on from here.');
  if (await showTab(run, 'settings')) document.getElementById('ws-set-activity')?.scrollIntoView({ block: 'center' });
}

async function review({ project, sources }: Run): Promise<void> {
  const answer = await window.api.reviewActivity(project.id);
  done(answer, 'The review could not start.');
  if ('sessionId' in answer) openStartedSession(answer.sessionId);
  await readSourcesAgain(project.id, sources);
}

export const ACTIVITY_ACTIONS: Handlers = {
  'open-signal': ({ kind, subject }, run) => showActivity(run, () => { wantSignal(run.project.id, { kind, subject }); }),
  'turn-on': turnOn,
  'review-activity': (_, run) => review(run),
};
