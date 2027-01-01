// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What to read again when the computer says something of the agents changed (store/connection), and after a write of this device.

import type { DesktopEvent } from '@axiboard/shared/remote/events';

/** The query keys that hold anything of the agents. Every read of agents/api.ts is under 'agent'. */
export const AGENT_KEYS: readonly (readonly string[])[] = [['agent'], ['agents'], ['agent-page'], ['agent-defaults'], ['agent-check'], ['schedules']];

const readsOf = (...methods: string[]): string[][] => methods.map((method) => ['agent', method]);

/** The query keys an event of the computer makes old; none for an event that says nothing of the agents. */
export function agentStaleKeys(event: DesktopEvent): readonly (readonly string[])[] {
  // An agent was made, changed or removed, or its sessions changed; a task shows its agent's name. Trials say it too.
  if (event === 'agent-profiles-changed') return AGENT_KEYS;
  // The squads are among the presets of New squad and among what a session can be asked for with `@`.
  if (event === 'agent-squads-changed') return [...readsOf('get-agent-squads'), ['squad-presets'], ['session-agents']];
  if (event === 'unattended-changed') return [['agent']];
  if (event === 'session-changes-changed') return readsOf('get-file-conflicts', 'get-file-sessions', 'get-branch-report', 'get-agent-experience');
  if (event === 'session-pull-requests-changed') return readsOf('get-branch-report');
  return [];
}
