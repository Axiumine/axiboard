// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check of the branch in the header of the session on screen, in every window that has one.
import { mountIsland } from '../../app/mount';
import { byIdInPage } from '../sidebar/page-lookups';
import { BranchHeader } from './BranchHeader';

export function installBranchCheck(): void {
  const ask = byIdInPage('terminal-header-ask');
  if (!ask) return;
  const host = ask.ownerDocument.createElement('span');
  host.className = 'agp-check-host';
  ask.before(host);
  mountIsland(host, <BranchHeader />, { sync: true });
}
