// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent's actions where a prompt is written for it (New session, a scheduled task): picking one writes its prompt.
// An action that works on selected text is not there: nothing is selected in a form.
import { useEffect, useState, type ReactElement } from 'react';
import { fillAgentPrompt, type AgentAction } from '../../../../shared/src/agent-knowledge';
import { branchWords } from './action-branch';

async function readActions(agentId: string): Promise<AgentAction[]> {
  const answer = agentId ? await window.api.getAgentActions(agentId) : [];
  return Array.isArray(answer) ? answer.filter((action) => !action.prompt.includes('{{selection}}')) : [];
}

/** The actions of the agent picked, none while they are read or when they cannot be. */
export function useFormActions(agentId: string): readonly AgentAction[] {
  const [actions, setActions] = useState<readonly AgentAction[]>([]);
  useEffect(() => {
    let stale = false;
    const show = (list: readonly AgentAction[]): void => {
      if (!stale) setActions(list);
    };
    readActions(agentId).then(show, () => show([]));
    return () => {
      stale = true;
    };
  }, [agentId]);
  return actions;
}

export interface ActionPlace {
  project: string;
  /** '' where the branch a session will find is not known. */
  branch?: string;
}

export const actionPrompt = (action: AgentAction, place: ActionPlace): string => fillAgentPrompt(action.prompt, { project: place.project, branch: branchWords(place.branch ?? '') });

export function ActionChips({ actions, onPick }: Readonly<{ actions: readonly AgentAction[]; onPick: (action: AgentAction) => void }>): ReactElement | null {
  if (!actions.length) return null;
  return (
    <div className="agp-chips">
      {actions.map((action) => (
        <button key={action.id} type="button" className="ws-chip" title="Use as the prompt" onClick={() => onPick(action)}>
          {action.name}
        </button>
      ))}
    </div>
  );
}
