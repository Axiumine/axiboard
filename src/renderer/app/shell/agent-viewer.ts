// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of an agent (views/agent-profiles) as one of the main area's viewers. Whatever shows something else there
// takes it away with this one call.
import { byIdInPage } from '../../views/sidebar/page-lookups';
import { app } from './state';

export function hideAgentViewer(): void {
  const viewer = byIdInPage('agent-viewer');
  if (viewer) viewer.style.display = 'none';
}

/**
 * A page that covered the main area was closed with the Agents tab picked: the agent's page is back. False on any other
 * tab, where the caller brings its own back.
 */
export function restoreAgentViewer(): boolean {
  const viewer = byIdInPage('agent-viewer');
  if (app.activeTab !== 'agents' || !viewer) return false;
  viewer.style.display = 'flex';
  return true;
}
