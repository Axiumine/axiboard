// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The squads of agents, the agents of the catalog that go back to what they were, and the JSON files of both (the
// desktop's remote-agents-squads.ts). A part of contract-agents.ts.

import type { AgentProfile } from '../agent-profile';
import type { SquadFields, SquadsState } from '../agent-squads';
import type { AgentDone, AgentFailure } from './dto-agents-profiles';
import type { AgentsFileKind, AgentsImported, AgentsImportPreview } from './dto-agents-squads';

type AgentSquadMethods = {
  'delete-agent-squad': { params: [p1: string]; result: AgentDone };
  'duplicate-agent-squad': { params: [p1: string]; result: { id: string } | AgentFailure };
  'get-agent-squads': { params: []; result: SquadsState | AgentFailure };
  /** The text of the file: of the whole list, or of one squad. */
  'get-agents-file': { params: [p1: AgentsFileKind, p2: string | null]; result: { text: string; count: number } | AgentFailure };
  /** The ids of the profiles that are not as the catalog has them. */
  'get-changed-agents': { params: []; result: string[] | AgentFailure };
  /** What read-agents-file showed, by its token. */
  'import-agents-file': { params: [p1: string]; result: AgentsImported | AgentFailure };
  'read-agents-file': { params: [p1: string]; result: AgentsImportPreview | AgentFailure };
  'restore-agent-squad': { params: [p1: string]; result: AgentDone };
  'restore-default-agent': { params: [p1: string]; result: AgentProfile | AgentFailure };
  'restore-default-agents': { params: []; result: { restored: number } | AgentFailure };
  'restore-default-squads': { params: []; result: AgentDone };
  /** With no id it makes a squad. */
  'save-agent-squad': { params: [p1: string | null, p2: SquadFields]; result: { id: string } | AgentFailure };
};

export type { AgentSquadMethods };
