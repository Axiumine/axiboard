// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The methods of the agents (the desktop's remote-agents.ts), a part of the contract (contract.ts).

import type { AgentCli } from '../agent-profile';
import type { RemoteAgent, RemoteAgentCheck, RemoteAgentDefaults, RemoteAgentPage, RemoteAgentSessions } from './dto-agents';

type AgentMethods = {
  'check-agent-start': {
    params: [p1: { profileId: string; projectId: string | null; projectPath: string; cli?: AgentCli | null; readOnly?: boolean | null }];
    result: RemoteAgentCheck | { error: string };
  };
  'get-agent-defaults': { params: [p1: string]; result: RemoteAgentDefaults };
  'get-agent-page': { params: [p1: string, p2?: number | null | undefined]; result: { agent: RemoteAgentPage; sessions: RemoteAgentSessions; total: number } | { error: string } };
  'get-agents': { params: []; result: { agents: RemoteAgent[] } };
};

export type { AgentMethods };
