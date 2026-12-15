// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Plans tab reads from the page it is on, always at call time: the shell's
// state (app/shell/state.ts), its plan panel (app/shell/core.ts), the message
// viewer's search and the Projects page's icons, imported (R23); the elements
// by id (the legacy consts hold the same ones).
import type { ViewerPanel } from '../viewer/viewer-panel';
import type { Plan } from './plans-list';
import { planPanel } from '../../app/shell/core';
import { app } from '../../app/shell/state';
import { PICONS } from '../../ui/icons';
import { byIdInPage } from '../sidebar/owner-document';
import { setTabFigure } from '../sidebar/tab-figures';
import { getJsonlSearch } from '../transcript/viewer';

/** A project of the project tree as the Plans tab needs it. */
export interface PlanProject {
  id: string;
  name: string;
  status?: string;
}

/** The handle the context menu gives back. */
export interface MenuHandle {
  remove(): void;
}

export const page = {
  cachedPlans: (): Plan[] | undefined => app.cachedPlans as unknown as Plan[] | undefined,
  cachedProjectTreeAll: (): { projects?: PlanProject[] } | undefined => app.cachedProjectTreeAll as unknown as { projects?: PlanProject[] } | undefined,
  activeTab: (): string | undefined => app.activeTab,
  planPanel: (): ViewerPanel => planPanel() as unknown as ViewerPanel,
  jsonlSearch: (): { close(arg?: boolean): void } | null | undefined => getJsonlSearch(),
  picons: (): Record<string, (size?: number) => string> => PICONS as unknown as Record<string, (size?: number) => string>,
  /** An element of the page by id (the shell's element table in app/shell/state.ts names the same ones), in either window (#plans-content is in the sidebar's). */
  el: (id: string): HTMLElement => byIdInPage(id) as HTMLElement,
};

/** Put `plans` in the page's cachedPlans array, in place (the same array for every reader, as before). */
export function replaceCachedPlans(plans: Plan[]): void {
  const list = page.cachedPlans();
  if (Array.isArray(list)) list.splice(0, list.length, ...plans);
  setTabFigure('plans', plans.length);
}
