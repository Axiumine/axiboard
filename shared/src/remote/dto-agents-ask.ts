// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Asking an agent, and what comes back of it (the desktop's src/main/agents/ask.ts).

export interface AgentAskRequest {
  profileId: string;
  question: string;
  selection: string;
  fromSessionId: string | null;
  projectId: string | null;
  mayRead: boolean;
  readOnly: boolean;
  actionId?: string;
}

export interface AgentAskReady {
  /** agentProfileId, agentHow 'asked', runtime, initialPrompt, continueFrom?, agentReadOnly. */
  options: Record<string, unknown>;
  masked: number;
  provider: string;
  fileUsed: boolean;
}

export interface AgentAskPreviewRequest {
  profileId: string;
  selection: string;
  fromSessionId: string | null;
}

export interface AgentAskPreview {
  /** The selection with its secrets masked. */
  selection: string;
  masked: number;
  /** Who gets the text, as the agent's CLI and model say. */
  provider: string;
  /** Who the session it is asked from already uses; null without one. */
  fromProvider: string | null;
  fromTitle: string;
  /** Whether that session has a conversation the agent can read. */
  canRead: boolean;
}

/** Where the answer of a session born from Ask goes back to. */
export interface AgentAskOrigin {
  sessionId: string;
  title: string;
  /** false where the answer can only be copied (OpenCode, a shell). */
  canInsert: boolean;
}

/** 'type': into the terminal, not sent. 'draft': the window puts it in the Chat's box. 'copy': only the text. */
export type AgentInsertHow = 'type' | 'draft' | 'copy';
