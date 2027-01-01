// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window.api's members for the squads of agents, for the JSON files of agents and squads, and for the agents of the
// catalog that go back to what they were (src/main/agents/squads-ipc.ts answers them).

import type { SquadFields, SquadsState } from '../../../shared/src/agent-squads';
import type { AgentProfile } from '../../../shared/src/agent-profile';
import type { AgentsFileKind, AgentsImported, AgentsImportPreview } from '../../../shared/src/remote/dto-agents-squads';
export type { AgentsFileKind, AgentsImported, AgentsImportItem, AgentsImportPreview, AgentsImportWrong } from '../../../shared/src/remote/dto-agents-squads';

type Failed = { error: string };
type Canceled = { canceled: true };
type Done = { ok: true };

export interface AgentSquadsApi {
  getAgentSquads(): Promise<SquadsState | Failed>;
  /** With no id it makes a squad. */
  saveAgentSquad(id: string | null, fields: SquadFields): Promise<{ id: string } | Failed>;
  duplicateAgentSquad(id: string): Promise<{ id: string } | Failed>;
  /** One of the app's can be restored. */
  deleteAgentSquad(id: string): Promise<Done | Failed>;
  /** One of the app's, as the app brings it. */
  restoreAgentSquad(id: string): Promise<Done | Failed>;
  /** All of the app's; the user's own stay. */
  restoreDefaultSquads(): Promise<Done | Failed>;
  /** The agents of the catalog that are not as the catalog has them, by the ids of their profiles. */
  getChangedAgents(): Promise<string[] | Failed>;
  /** Its words, skills and settings are the catalog's again; what it remembers and did stays. */
  restoreDefaultAgent(id: string): Promise<AgentProfile | Failed>;
  /** The same for all of those that changed; says how many. */
  restoreDefaultAgents(): Promise<{ restored: number } | Failed>;
  /** Writes the file where the user chooses. */
  exportAgentsFile(kind: AgentsFileKind): Promise<{ ok: true; count: number } | Canceled | Failed>;
  /** The file's text: of the whole list, or of one squad. */
  getAgentsFile(kind: AgentsFileKind, squadId: string | null): Promise<{ text: string; count: number } | Failed>;
  /** Shows what the file that the user chooses would bring. */
  pickAgentsFile(): Promise<AgentsImportPreview | Canceled | Failed>;
  /** The same for a text that was pasted. */
  readAgentsFile(text: string): Promise<AgentsImportPreview | Failed>;
  importAgentsFile(token: string): Promise<AgentsImported | Failed>;
  onAgentSquadsChanged(callback: () => void): () => void;
}
