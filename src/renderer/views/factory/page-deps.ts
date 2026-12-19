// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Factory tab asks of the project page: which project is selected and which tab it shows. Read when used, so a
// test can stand in for the page (the knowledge tab does the same, with its page-deps).
import { projectHelpers } from '../projects/helpers-island';

export const pageDeps = {
  /** The id of the project the page shows, or undefined when none. */
  selectedProjectId: (): string | undefined => projectHelpers().selectedProject()?.id,
  /** The tab the project shows. */
  projectTab: (projectId: string): string => projectHelpers().projectTab(projectId),
};

/**
 * Whether the person is looking at the Factory tab of this project right now: its body is in the page, the project is the
 * selected one, the tab is the one it shows and the document is visible. A tab left mounted behind another is not in front.
 */
export function factoryInFront(projectId: string, body: HTMLElement): boolean {
  return body.isConnected && body.ownerDocument.visibilityState === 'visible'
    && pageDeps.selectedProjectId() === projectId && pageDeps.projectTab(projectId) === 'factory';
}
