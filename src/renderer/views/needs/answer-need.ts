// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a button of a need does. A yes or a no is given here; what opens something goes to its project first, on the
// Projects tab, and then does what the same button of that project's Overview does.
import { PROJECT_NEEDS, type EveryNeed } from '../../../../shared/src/overview/everywhere';
import type { Action } from '../../../../shared/src/overview/types';
import { textIn } from '../../../common/unknown-values';
import { openInApp } from '../../app/shell/open-in-app';
import { app } from '../../app/shell/state';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { runAction } from '../overview/actions';
import { sourcesOf } from '../overview/source-store';
import { call } from '../project-page/shell-page';
import { selectProject } from '../projects/drawers-render';
import { queryInPage } from '../sidebar/page-lookups';
import { revealFromSidebar } from '../sidebar/reveal';

/** Deny or Allow, of a session's permission or of a question of Axiboard's own. */
async function answer(action: Extract<Action, { op: 'answer-permission' | 'answer-confirmation' }>): Promise<void> {
  if (action.op === 'answer-permission') {
    const given = await window.api.answerPermission(action.sessionId, action.callId, action.yes);
    if ('error' in given) alertOnTarget(given.error);
  } else if (!(await window.api.answerConfirmation(action.id, action.yes)).ok) alertOnTarget('This question is no longer open.');
  await sourcesOf('*').readAgain(['waiting']);
}

async function inProject(need: EveryNeed, action: Action, anchor: HTMLElement): Promise<void> {
  const project = need.projectId ? call.findTreeProject(need.projectId) : null;
  if (!project) return;
  if (action.op.startsWith('open-')) {
    revealFromSidebar(false);
    if (app.activeTab !== 'projects') queryInPage('.sidebar-tab[data-tab="projects"]')?.click();
    selectProject(project.id);
  }
  await runAction(project, action, { anchor, confirm: undefined, sources: PROJECT_NEEDS });
}

export async function answerNeed(need: EveryNeed, action: Action, { anchor, confirm }: { anchor: HTMLElement; confirm?: string | undefined }): Promise<void> {
  if (confirm && !confirmOnTarget(confirm)) return;
  try {
    if (action.op === 'answer-permission' || action.op === 'answer-confirmation') await answer(action);
    else if (action.op === 'open-session') {
      revealFromSidebar(true);
      openInApp({ kind: 'session', sessionId: action.id });
    } else await inProject(need, action, anchor);
  } catch (error) {
    alertOnTarget(textIn(error));
  }
}
