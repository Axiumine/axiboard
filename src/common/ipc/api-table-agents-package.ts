// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api that export and import an agent, a part of AGENTS_TABLE (api-table-agents.ts).
// Their handlers are in src/main/agents/agent-package-ipc.ts, their types in agents-package-api.d.ts.

export const AGENTS_PACKAGE_TABLE = {
  previewAgentExport: { kind: 'invoke', channel: 'preview-agent-export', args: ['id', 'includeMemory'] },
  saveAgentExport: { kind: 'invoke', channel: 'save-agent-export', args: ['id', 'includeMemory', 'hash'] },
  getImportableSubagents: { kind: 'invoke', channel: 'get-importable-subagents', args: ['projectId'] },
  pickAgentImport: { kind: 'invoke', channel: 'pick-agent-import', args: ['kind'] },
  readImportableSubagent: { kind: 'invoke', channel: 'read-importable-subagent', args: ['path'] },
  importAgent: { kind: 'invoke', channel: 'import-agent', args: ['token'] },
} as const;
