// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the launch of an agent's session passes from one part to the next: the launch itself (agent-launch.ts), each CLI's
// harness, and what the agent remembers and knows.

import type { AgentMemory, AgentSkill } from '../../../shared/src/agent-knowledge';

/** What main adds to the options of an agent's session. Never taken from a window, a phone or a session. */
export interface AgentStart {
  profileId: string;
  slug: string;
  name: string;
  revision: number;
  /** All the agent is told: who it is, its instructions, what it remembers, its skills. */
  text: string;
  /** The same text in a private file, already written. */
  file: string;
  /** The folder of its approved skills, for Claude Code alone; null when it has none. */
  pluginDir: string | null;
  readOnly: boolean;
  /** Whether the conversation began with this agent: Claude Code and Codex keep the text a conversation began with. */
  born: boolean;
}

/** What a launch reads of an agent's memory and skills. */
export interface AgentKnowledge {
  /** The entries in use, everywhere and in this project, in the order they enter the context; none that is stale. */
  memory(profileId: string, projectId: string | null): readonly AgentMemory[];
  /** The lines of what the agent did recently in the project, but in the session `sessionId` (recent-work.ts). */
  recent(profileId: string, projectId: string | null, sessionId: string): readonly string[];
  /** The skills that are approved and on. */
  skills(profileId: string): readonly AgentSkill[];
  /** Writes the folder of its approved skills anew and says where it is; null when it has none. */
  skillFolder(profile: { id: string; slug: string }): string | null;
}
