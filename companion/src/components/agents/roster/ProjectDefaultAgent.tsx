// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The default agent of a project, on its Settings tab: the one New session and Start offer first.

import { useRef } from 'react';

import { useAgentSend } from '@/agents/api';
import { useAgentDefaults } from '@/agents/queries';
import { useDefaultChoice } from '@/agents/roster/useRoleChoice';
import type { RemoteSavedAgent } from '@axiboard/shared/remote/dto-agents';
import { RolePick, type RoleChoice } from './RolePick';

/**
 * A saved default that cannot start is in `saved` alone, which a computer from before does not send: it is shown by its
 * name, as the desktop does, and None takes it off.
 */
export function useSavedDefault(value: RoleChoice, scope: 'project' | 'track', scopeId: string, saved: RemoteSavedAgent | null | undefined): RoleChoice {
  const { busy, send } = useAgentSend();
  const sending = useRef(false);
  if (!saved || value.chosen || value.choices.some(({ key }) => key === saved.id)) return value;
  const [none, ...others] = value.choices;
  const pick = (id: string) => {
    if (id === saved.id) return;
    if (id) return value.pick(id);
    if (sending.current) return;
    sending.current = true;
    void send('set-agent-default', [scope, scopeId, null]).finally(() => {
      sending.current = false;
    });
  };
  const choices = [none!, { key: saved.id, label: `${saved.name} (cannot start)` }, ...others];
  return { shown: true, choices, chosen: saved.id, busy: value.busy || busy, pick };
}

export function ProjectDefaultAgent({ projectId }: { projectId: string }) {
  const choice = useDefaultChoice('project', projectId, projectId, 'None');
  const { defaults } = useAgentDefaults(projectId);
  const value = useSavedDefault(choice, 'project', projectId, defaults?.saved?.project);
  return <RolePick value={value} title="Default agent" label="Default agent" help="Offered first by New session and Start. A track can pick its own." />;
}
