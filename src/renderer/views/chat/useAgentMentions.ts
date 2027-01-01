// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents the session can be asked for with `@` in the Chat's box, in any CLI: the user's and the ready ones of the
// catalog, none while Axiboard's tools are off in the session. Read when a message starts to name somebody.
import { useEffect, useState } from 'react';
import type { MentionAgent } from '../../../../shared/src/agent-mentions';

const NO_AGENTS: readonly MentionAgent[] = [];

export function useAgentMentions(sessionId: string, naming: boolean): readonly MentionAgent[] {
  const [read, setRead] = useState<{ sessionId: string; agents: readonly MentionAgent[] } | null>(null);
  useEffect(() => {
    if (!naming) return undefined;
    let live = true;
    const load = async (): Promise<void> => {
      const agents = await window.api.getSessionAgents(sessionId);
      if (live) setRead({ sessionId, agents });
    };
    load().catch((err: unknown) => console.error('Could not read the agents:', err));
    return () => {
      live = false;
    };
  }, [sessionId, naming]);
  return read && read.sessionId === sessionId ? read.agents : NO_AGENTS;
}
