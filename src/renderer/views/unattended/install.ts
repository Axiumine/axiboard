// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The unattended work in this window: "Hand over tonight" in the header of an agent's page.
import { PICONS } from '../../ui/icons';
import { registerAgentAction } from '../agent-profiles/agent-actions';
import { whyNotStartable } from '../agent-profiles/startable';
import { alertOnTarget } from '../../ui/overlay-target';
import { openHandOver, openUnattended } from './open';

/** The click of the morning summary's notification opens its list; false for any other page. */
export function openedSummary(target: string): boolean {
  if (target !== 'unattended/brief') return false;
  openUnattended();
  return true;
}

export function installUnattended(): void {
  registerAgentAction({
    id: 'hand-over',
    label: 'Hand over tonight',
    icon: PICONS.clock(13),
    order: 30,
    run: (agent) => {
      const why = whyNotStartable(agent);
      if (why) alertOnTarget(why);
      else void openHandOver({ profileId: agent.id });
    },
  });
}
