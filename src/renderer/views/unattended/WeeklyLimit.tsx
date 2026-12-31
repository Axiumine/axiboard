// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent's Settings › Weekly limit: over it, what you did not ask for does not start; what you start says so.
import type { ReactElement } from 'react';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { changing } from '../agent-profiles/agent-changes';
import { Field, Group, TextSetting } from '../agent-profiles/settings-fields';
import { useAgentUsage } from './use-agent-usage';

export function WeeklyLimit({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  const { usage, read } = useAgentUsage(agent.id);
  const save = async (text: string): Promise<boolean> => {
    const done = await changing(() => window.api.setAgentWeeklyLimit(agent.id, Number(text.replaceAll(/[\s,]/g, '') || 0)));
    if (done) read();
    return done !== null;
  };
  return (
    <Group title="Weekly limit">
      <Field label="Tokens a week" text="Input, output and cache writes since Monday. Over it, nothing you did not ask for starts with this agent, and your own starts warn you. What it uses in a project whose activity index is off is not counted. Empty is no limit.">
        <TextSetting label="Tokens a week" value={usage?.weeklyTokens ? String(usage.weeklyTokens) : ''} placeholder="No limit" maxLength={16} onSave={save} />
      </Field>
    </Group>
  );
}
