// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The methods of the agents (the desktop's remote-agents*.ts), a part of the contract (contract.ts): the ones a device
// had first are here, the others in the contract-agents-*.ts files.

import type { AgentCli } from '../agent-profile';
import type { AgentAskMethods } from './contract-agents-ask';
import type { AgentCatalogMethods } from './contract-agents-catalog';
import type { AgentKnowledgeMethods } from './contract-agents-knowledge';
import type { AgentProfileMethods } from './contract-agents-profiles';
import type { AgentQualityMethods } from './contract-agents-quality';
import type { AgentSquadMethods } from './contract-agents-squads';
import type { AgentUnattendedMethods } from './contract-agents-unattended';
import type { RemoteAgent, RemoteAgentCheck, RemoteAgentDefaults, RemoteAgentPage, RemoteAgentSessions } from './dto-agents';

type AgentStartMethods = {
  'check-agent-start': {
    params: [p1: { profileId: string; projectId: string | null; projectPath: string; cli?: AgentCli | null; readOnly?: boolean | null; claudeConfigDir?: string | null }];
    result: RemoteAgentCheck | { error: string };
  };
  'get-agent-defaults': { params: [p1: string]; result: RemoteAgentDefaults };
  'get-agent-page': { params: [p1: string, p2?: number | null | undefined]; result: { agent: RemoteAgentPage; sessions: RemoteAgentSessions; total: number } | { error: string } };
  'get-agents': { params: []; result: { agents: RemoteAgent[] } };
};

type AgentMethods = AgentStartMethods & AgentProfileMethods & AgentKnowledgeMethods & AgentAskMethods & AgentCatalogMethods & AgentQualityMethods & AgentSquadMethods & AgentUnattendedMethods;

export type { AgentMethods };
