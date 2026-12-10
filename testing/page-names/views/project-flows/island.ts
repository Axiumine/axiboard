// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/project-flows/island.ts (legacy projects-view.js, promptNewTrack ... removeProjectFlow), for
// the tests that drive a page by them (testing/page-names/README.md): the flows installProjectFlows made, under their
// old names, so the production install runs first.
import { projectFlows } from '../../../../src/renderer/views/project-flows/island';
import type { ProjectFlows } from '../../../../src/renderer/views/project-flows/flows';

/** The functions projects-view.js defined between promptNewTrack and removeProjectFlow. */
export const PROJECT_FLOW_GLOBALS = [
  'promptNewTrack', 'renameProjectFlow', 'renameTrackFlow', 'renameSessionFlow', 'attachFolderFlow', 'confirmDetachFolder',
  'detachFolderFlow', 'deleteTrackFlow', 'projectWorktreesWithState', 'deleteProjectWorktrees', 'runningWorkInProject',
  'anyRunningWork', 'stopRunningWork', 'runningWorkLines', 'busyNote', 'dialogListHtml', 'confirmStopWork', 'confirmMarkDone',
  'toggleTrackDone', 'toggleProjectDone', 'stopAllInProject', 'isProjectSnoozed', 'projectSnoozedKey', 'armProjectWakeTimer',
  'snoozeProject', 'wakeProject', 'pickSnoozeTime', 'snoozeSubmenu', 'snoozeMenuItems', 'projectStatusChip',
  'isRemoveProjectWord', 'confirmRemoveProject', 'removeProjectFlow',
] as const satisfies readonly (keyof ProjectFlows)[];

export function installProjectFlows(target: Record<string, unknown> = window as unknown as Record<string, unknown>): void {
  const flows = projectFlows();
  for (const name of PROJECT_FLOW_GLOBALS) {
    target[name] = (...args: unknown[]) => (flows[name] as (...a: unknown[]) => unknown)(...args);
  }
}
