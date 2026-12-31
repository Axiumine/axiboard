// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window.api's members that take an agent out of the app as a folder and bring one in (src/main/agents/agent-package*.ts).

import type { AgentCli } from '../../../shared/src/agent-profile';

type Failed = { error: string };
type Canceled = { canceled: true };

/** One file of the folder, as it will be written or as it will be imported. */
export interface AgentPackageFile {
  path: string;
  text: string;
}

export interface AgentExportPreview {
  /** Of the files: the save writes these or nothing. */
  hash: string;
  files: AgentPackageFile[];
  /** What was taken out of the texts, by file. */
  removed: { file: string; what: string; count: number }[];
  /** What of the agent is not in the folder. */
  leftOut: string[];
}

export interface AgentImportPreview {
  /** What importAgent takes: only what was shown is imported. */
  token: string;
  name: string;
  role: string;
  cli: AgentCli;
  model: string;
  effort: string;
  files: AgentPackageFile[];
  /** What to look at in the texts before approving. */
  warnings: string[];
  /** What is not taken, and what was changed. */
  notes: string[];
}

/** A Claude Code subagent found in a folder of a project. */
export interface AgentImportableSubagent {
  path: string;
  name: string;
  description: string;
  /** The name of the folder it is in. */
  source: string;
}

export interface AgentPackageApi {
  previewAgentExport(id: string, includeMemory: boolean): Promise<AgentExportPreview | Failed>;
  saveAgentExport(id: string, includeMemory: boolean, hash: string): Promise<{ ok: true; folder: string } | Canceled | Failed>;
  getImportableSubagents(projectId: string): Promise<AgentImportableSubagent[] | Failed>;
  pickAgentImport(kind: 'folder' | 'file'): Promise<AgentImportPreview | Canceled | Failed>;
  readImportableSubagent(path: string): Promise<AgentImportPreview | Failed>;
  importAgent(token: string): Promise<{ id: string } | Failed>;
}
