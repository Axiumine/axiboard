// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The JSON files of the agents and of the squads, as they are shown before they are imported (the desktop's
// src/main/agents/agents-file/).

import type { AgentPackageFile } from './dto-agents-package';

/** Which list a file has. One of squads brings the agents of the user's that they use, too. */
export type AgentsFileKind = 'agents' | 'squads';

/** `same`: the file has nothing that is not here already, and nothing is written for it. */
export type AgentsImportStatus = 'new' | 'replaces' | 'same';

export interface AgentsImportItem {
  what: 'agent' | 'squad';
  /** As the file calls it. */
  id: string;
  name: string;
  status: AgentsImportStatus;
  /** The texts as they will be; none when nothing is written. */
  files: AgentPackageFile[];
  /** What to look at in the texts. */
  warnings: string[];
  /** What changes, what is not taken, and what waits for the user. */
  notes: string[];
}

/** An entry that is not imported. */
export interface AgentsImportWrong {
  what: AgentsImportItem['what'];
  name: string;
  reason: string;
}

export interface AgentsImportPreview {
  /** What importAgentsFile takes: only what was shown is imported. */
  token: string;
  items: AgentsImportItem[];
  wrong: AgentsImportWrong[];
}

/** How many were written. */
export interface AgentsImported {
  agents: number;
  squads: number;
}
