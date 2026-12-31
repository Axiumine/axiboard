// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which agent has a place in a project (the default of the project or of a track, the merge queue's fixer, a reviewer
// of the factory): the choices, what is saved, and its change. Saved as it is picked; a refusal is told.

import { useRef } from 'react';

import { useAgentRead, useAgentSend } from '@/agents/api';
import { useAgentDefaults } from '@/agents/queries';
import { useCapability } from '@/store/connection';
import { whyNotStartable } from '@axiboard/shared/agents-roster-list';
import type { Choice } from '@/worktrees/model';

/** The agents that can start a session, and for a saved one that cannot, its name with why it is still there. */
function useChoices(chosen: string, none: string) {
  const rows = useAgentRead('get-agent-profiles', []).data ?? [];
  const startable = rows.filter((row) => !whyNotStartable(row));
  const saved = rows.find((row) => row.id === chosen);
  const gone = saved && whyNotStartable(saved) ? [{ key: saved.id, label: `${saved.name} (cannot start)` }] : [];
  const choices: Choice[] = [{ key: '', label: none }, ...gone, ...startable.map((row) => ({ key: row.id, label: row.name }))];
  return { choices, shown: startable.length > 0 || gone.length > 0 };
}

export function useDefaultChoice(scope: 'project' | 'track', projectId: string, scopeId: string, none: string) {
  const supported = useCapability('set-agent-default');
  const { defaults } = useAgentDefaults(supported ? projectId : undefined);
  const chosen = (scope === 'project' ? defaults?.project : defaults?.tracks[scopeId]) ?? '';
  const { choices, shown } = useChoices(chosen, none);
  const { busy, send } = useAgentSend();
  const sending = useRef(false);
  const pick = (id: string) => {
    if (sending.current || id === chosen) return;
    sending.current = true;
    void send('set-agent-default', [scope, scopeId, id || null]).finally(() => {
      sending.current = false;
    });
  };
  return { shown: supported && !!defaults && shown, choices, chosen, busy, pick };
}

export function useProjectRoleChoice(projectId: string, role: string, none: string) {
  const supported = useCapability('set-agent-project-role');
  const settings = useAgentRead('get-agent-landing-settings', supported ? [projectId] : null).data;
  const chosen = settings?.roles[role] ?? '';
  const { choices, shown } = useChoices(chosen, none);
  const { busy, send } = useAgentSend();
  const sending = useRef(false);
  const pick = (id: string) => {
    if (sending.current || id === chosen) return;
    sending.current = true;
    void send('set-agent-project-role', [projectId, role, id || null]).finally(() => {
      sending.current = false;
    });
  };
  return { shown: supported && !!settings && shown, choices, chosen, busy, pick };
}
