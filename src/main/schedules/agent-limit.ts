// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A scheduled task that a limited session made, changed or turned on runs within that session's limit: it is kept in the
// task's approval, which the start of the agent reads (agents/launch-policy.ts). Such a task counts as the session's, so
// it runs with the folder's permissions.

import type Database from 'better-sqlite3';
import { AGENT_TOOL_GROUPS, type AgentToolGroup } from '../../../shared/src/agent-profile';
import { readApproval } from '../agents/launch-policy';
import { createAgentPrompts } from './agent-prompts';

export function holdScheduleLimit(database: Database.Database, scheduleId: string, limit: readonly AgentToolGroup[]): void {
  const row = database.prepare<[string], { prompt: string; agentApproval: string | null }>('SELECT prompt, agentApproval FROM schedules WHERE id = ?').get(scheduleId);
  const approval = readApproval(row?.agentApproval ?? null);
  // Without an agent nothing could keep the limit: such a call is refused before it gets here (agents/agent-tools.ts).
  if (!row || !approval) return;
  const toolLimit = AGENT_TOOL_GROUPS.filter((group) => limit.includes(group) && (approval.toolLimit?.includes(group) ?? true));
  createAgentPrompts(database).mark(scheduleId, row.prompt);
  database.prepare<[string, string]>('UPDATE schedules SET agentApproval = ? WHERE id = ?').run(JSON.stringify({ ...approval, toolLimit }), scheduleId);
}
