// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The profiles of the agents, their versions, sessions and defaults (the desktop's remote-agents-profiles.ts). A part of contract-agents.ts.

import type { AgentDraft, AgentProfile, AgentProfileRow, AgentRevision, AgentSessionRow, AgentStatus } from '../agent-profile';
import type { AgentTemplate } from '../agent-templates';
import type { AgentFailure, AgentDone, AgentDefaultScope, AgentToolSet } from './dto-agents-profiles';

type AgentProfileMethods = {
  'approve-agent-profile': { params: [p1: string]; result: AgentProfile | AgentFailure };
  'create-agent-profile': { params: [p1: AgentDraft & { templateId?: string }]; result: AgentProfile | AgentFailure };
  'delete-agent-profile': { params: [p1: string]; result: { ok: true; pausedSchedules: number } | AgentFailure };
  'duplicate-agent-profile': { params: [p1: string]; result: AgentProfile | AgentFailure };
  'get-agent-context': { params: [p1: string, p2: string | null]; result: { text: string; memoryUsed: number; memoryBudget: number } | AgentFailure };
  'get-agent-profile': { params: [p1: string]; result: AgentProfile | null };
  'get-agent-profiles': { params: []; result: AgentProfileRow[] };
  'get-agent-revisions': { params: [p1: string]; result: AgentRevision[] };
  'get-agent-sessions': { params: [p1: string, p2: number]; result: { rows: AgentSessionRow[]; total: number } };
  'get-agent-templates': { params: []; result: AgentTemplate[] };
  'get-agent-tool-sets': { params: []; result: AgentToolSet[] };
  'move-agent-profile': { params: [p1: string, p2: number]; result: AgentDone };
  'reset-agent-profile': { params: [p1: string]; result: AgentProfile | AgentFailure };
  'restore-agent-revision': { params: [p1: string, p2: number]; result: AgentProfile | AgentFailure };
  'set-agent-default': { params: [p1: AgentDefaultScope, p2: string, p3: string | null]; result: AgentDone };
  'set-agent-profile-status': { params: [p1: string, p2: AgentStatus]; result: AgentProfile | AgentFailure };
  'update-agent-profile': { params: [p1: string, p2: AgentDraft]; result: AgentProfile | AgentFailure };
};

export type { AgentProfileMethods };
