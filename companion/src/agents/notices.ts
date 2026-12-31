// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A notification about an agent was tapped: its target is `<id>/<tab>` of the agent's page, or the unattended work
// ('unattended/brief'), as on the desktop.

import { hasCapability, useConnection } from '@/store/connection';
import { openAgentPage, openUnattended } from './routes';
import { agentTabOf } from './tabs';

/** False with a computer whose agents this device cannot open: the notification then opens what it did before. */
export function openAgentNotice(target: string): boolean {
  if (!hasCapability(useConnection.getState().status, 'create-agent-profile')) return false;
  if (target === 'unattended/brief') openUnattended();
  else {
    const [id, tab] = target.split('/');
    openAgentPage(id, agentTabOf(tab));
  }
  return true;
}
