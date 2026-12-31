// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Asking an agent, what a model proposes for one, export and import (the desktop's remote-agents-ask.ts,
// remote-agents-learn.ts and remote-agents-package.ts). A part of contract-agents.ts.

import type { AgentFailure, AgentDone } from './dto-agents-profiles';
import type { AgentAskRequest, AgentAskReady, AgentAskPreviewRequest, AgentAskPreview, AgentAskOrigin } from './dto-agents-ask';
import type { AgentLearnRequest, AgentLearnPreview, AgentLearnResult, AgentLearnChoice } from './dto-agents-learn';
import type { AgentExportPreview, AgentExportScope, AgentImportPreview, AgentImportableSubagent } from './dto-agents-package';

type AgentAskMethods = {
  'apply-agent-learn': { params: [p1: string, p2: AgentLearnChoice]; result: { ok: true; profileId: string } | AgentFailure };
  'cancel-agent-learn': { params: [p1: string]; result: AgentDone };
  'get-agent-ask-origin': { params: [p1: string]; result: AgentAskOrigin | null };
  'get-importable-subagents': { params: [p1: string]; result: AgentImportableSubagent[] | AgentFailure };
  'import-agent': { params: [p1: string, p2?: boolean]; result: { id: string } | AgentFailure };
  'insert-agent-answer': { params: [p1: string, p2: 'copy']; result: { ok: true; text: string } | AgentFailure };
  'insert-agent-request': { params: [p1: string, p2: string, p3: 'copy']; result: { ok: true; text: string } | AgentFailure };
  'prepare-agent-ask': { params: [p1: AgentAskRequest]; result: AgentAskReady | AgentFailure };
  'prepare-agent-learn': { params: [p1: AgentLearnRequest]; result: AgentLearnPreview | AgentFailure };
  'preview-agent-ask': { params: [p1: AgentAskPreviewRequest]; result: AgentAskPreview | AgentFailure };
  'preview-agent-export': { params: [p1: string, p2: AgentExportScope]; result: AgentExportPreview | AgentFailure };
  'read-agent-import': { params: [p1: { kind: 'folder' | 'file'; path: string }]; result: AgentImportPreview | AgentFailure };
  'read-agent-import-text': { params: [p1: { name: string; text: string }]; result: AgentImportPreview | AgentFailure };
  'read-importable-subagent': { params: [p1: string]; result: AgentImportPreview | AgentFailure };
  'save-agent-export-to': { params: [p1: string, p2: AgentExportScope, p3: string, p4: string]; result: { ok: true; folder: string } | AgentFailure };
  'send-agent-learn': { params: [p1: string]; result: AgentLearnResult | AgentFailure };
};

export type { AgentAskMethods };
