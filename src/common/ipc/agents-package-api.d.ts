// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window.api's members that take an agent out of the app as a folder and bring one in (src/main/agents/agent-package*.ts).

import type { AgentExportPreview, AgentExportScope, AgentImportPreview, AgentImportableSubagent } from '../../../shared/src/remote/dto-agents-package';
export type { AgentPackageFile, AgentExportScope, AgentExportPreview, AgentImportPreview, AgentImportableSubagent } from '../../../shared/src/remote/dto-agents-package';

type Failed = { error: string };
type Canceled = { canceled: true };

export interface AgentPackageApi {
  previewAgentExport(id: string, scope: AgentExportScope): Promise<AgentExportPreview | Failed>;
  saveAgentExport(id: string, scope: AgentExportScope, hash: string): Promise<{ ok: true; folder: string } | Canceled | Failed>;
  getImportableSubagents(projectId: string): Promise<AgentImportableSubagent[] | Failed>;
  pickAgentImport(kind: 'folder' | 'file'): Promise<AgentImportPreview | Canceled | Failed>;
  readImportableSubagent(path: string): Promise<AgentImportPreview | Failed>;
  /** `asItWas`: the agent of a complete export comes back approved, with what it knew in use. */
  importAgent(token: string, asItWas: boolean): Promise<{ id: string } | Failed>;
}
