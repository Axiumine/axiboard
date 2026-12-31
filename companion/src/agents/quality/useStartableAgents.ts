// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useAgentRead } from '@/agents/api';

/** The agents of the computer, and those a session can start with: active and approved. */
export function useStartableAgents() {
  const read = useAgentRead('get-agent-profiles', []);
  const rows = read.data ?? [];
  return { ...read, rows, startable: rows.filter((row) => row.status === 'active' && row.approved) };
}
