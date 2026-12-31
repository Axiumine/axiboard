// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of Axiboard an agent's sessions may use, by the names the user reads. Which tools each has is in
// src/main/agents/agent-toolsets.ts.

import type { AgentToolGroup } from '../../shared/src/agent-profile';

export const TOOL_GROUPS: Readonly<Record<AgentToolGroup, { label: string; what: string }>> = {
  read: { label: 'Read', what: 'Looking at projects, sessions and what was done, and answering its own squad and you.' },
  plan: { label: 'Plan and todos', what: 'Reading and changing the plan and the todos of projects.' },
  sessions: { label: 'Sessions', what: 'Starting, stopping and arranging sessions, asking agents and planning tasks.' },
  projects: { label: 'Projects', what: 'Changing projects, folders and agents, running project tasks and the merge queue.' },
  devices: { label: 'Devices', what: 'Sending texts and files to your other devices.' },
  screen: { label: 'Screen', what: 'Looking at your screen and drawing on it, when that is turned on.' },
};
