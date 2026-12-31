// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window.api's members that take an agent out of the app as a folder and bring one in (src/main/agents/agent-package*.ts).

import type { AgentExportPreview, AgentImportPreview, AgentImportableSubagent } from '../../../shared/src/remote/dto-agents-package';
export type { AgentPackageFile, AgentExportPreview, AgentImportPreview, AgentImportableSubagent } from '../../../shared/src/remote/dto-agents-package';

type Failed = { error: string };
type Canceled = { canceled: true };

export interface AgentPackageApi {
  previewAgentExport(id: string, includeMemory: boolean): Promise<AgentExportPreview | Failed>;
  saveAgentExport(id: string, includeMemory: boolean, hash: string): Promise<{ ok: true; folder: string } | Canceled | Failed>;
  getImportableSubagents(projectId: string): Promise<AgentImportableSubagent[] | Failed>;
  pickAgentImport(kind: 'folder' | 'file'): Promise<AgentImportPreview | Canceled | Failed>;
  readImportableSubagent(path: string): Promise<AgentImportPreview | Failed>;
  importAgent(token: string): Promise<{ id: string } | Failed>;
}
