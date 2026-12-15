// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The numbers of the sidebar's icons that the page has to ask main for: the
// plans and the files dropped on the sidebar (src/main/ipc/sidebar-counts.ts,
// which reads none of them).
import type { SidebarCounts } from '../../../../shared/src/remote/dto-files';
import { countOpenFiles } from '../files/open-files';
import { setTabFigure } from './tab-figures';

/** Count them again. A failure keeps the numbers there are. */
export async function refreshSidebarCounts(): Promise<void> {
  const counts = await (window.api.getSidebarCounts() as Promise<SidebarCounts | null | undefined>).catch(() => null);
  if (!counts) return;
  setTabFigure('plans', counts.plans);
  countOpenFiles(counts.openedFiles);
}
