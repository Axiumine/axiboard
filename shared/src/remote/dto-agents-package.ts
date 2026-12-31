// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent taken out of the app as a folder and brought in (the desktop's src/main/agents/agent-package*.ts).

import type { AgentCli } from '../agent-profile';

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
