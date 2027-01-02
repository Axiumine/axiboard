// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reviews a project asks before a change lands. Saved as they are changed; taking one away asks first.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { startableAgents } from '@axiboard/shared/agents-actions-start';
import { LANDING_HELP, LANDING_TITLE, NO_REVIEWER } from '@axiboard/shared/agents-quality-words';
import type { AgentLandingRule } from '@axiboard/shared/remote/dto-agents-review';
import { useState, type ReactNode } from 'react';
import { accepted, attempt } from '../../ui/attempt';
import type { Dialogs, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, State } from '../../ui/kit';
import { plainText } from '../../ui/plain-text';
import { projectOf } from '../../ui/target';
import { ask, CHANGES, request } from '../agents/data';
import { agentChoices, agentName } from './names';
import { ruleRow, ruleRows, withAlways, type RuleRow } from './rules-model';

interface Read {
  readonly agents: readonly AgentProfileRow[];
  readonly rules: readonly AgentLandingRule[];
}

interface Editing extends Read {
  readonly dialogs: Dialogs;
  readonly save: (rules: AgentLandingRule[]) => Promise<void>;
}

async function pickAlways({ agents, rules, dialogs, save }: Editing, saved: string): Promise<void> {
  const picked = await dialogs.pick({ title: 'Reviewer of every change', choices: agentChoices(agents, saved, 'Nobody'), initial: saved });
  if (picked !== null) await save(withAlways(rules, picked));
}

async function addPath({ agents, rules, dialogs, save }: Editing): Promise<void> {
  const pattern = (await dialogs.prompt({ title: 'Paths, as a glob', label: 'such as src/api/**', verb: 'add' }))?.trim();
  if (!pattern) return;
  const profileId = await dialogs.pick({ title: 'Reviewer of these paths', choices: agentChoices(agents, '', 'Nobody') });
  if (profileId) await save([...rules, { pattern, profileId }]);
}

async function removeRule({ agents, rules, dialogs, save }: Editing, rule: AgentLandingRule): Promise<void> {
  const text = `Changes to ${plainText(rule.pattern)} will not ask a review of ${agentName(agents, rule.profileId)} before landing.`;
  if (await dialogs.confirm({ title: 'Remove this rule?', text, yes: 'Remove', danger: true })) await save(rules.filter((one) => one !== rule));
}

function Rules({ read, editing, focused }: Readonly<{ read: Read; editing: Editing; focused: boolean }>): ReactNode {
  const [selected, setSelected] = useState<string | null>(null);
  const rows = ruleRows(read.rules);
  const row = rows.find((one) => one.id === selected);
  const open = (one: RuleRow): void => {
    if (one.kind === 'always') void pickAlways(editing, one.profileId);
    else if (one.kind === 'add') void addPath(editing);
  };
  useKeys(focused, row?.kind === 'path' ? [{ key: 'x', label: 'remove', run: () => void removeRule(editing, row.rule) }] : []);
  return <List items={rows} keyOf={(one) => one.id} row={(one) => ruleRow(one, read.agents)} focused={focused} onSelect={(one) => setSelected(one.id)} onOpen={open} />;
}

function Landing({ projectId, focused }: Readonly<{ projectId: string; focused: boolean }>): ReactNode {
  const { link, dialogs } = useShell();
  const loaded = useLoaded(
    `landing:${projectId}`,
    async (engine): Promise<Read> => {
      const [agents, settings] = await Promise.all([ask(engine, 'get-agent-profiles'), request(engine, 'get-agent-landing-settings', projectId)]);
      return { agents, rules: settings.rules };
    },
    CHANGES,
  );
  // What is refused is said, and what is saved is read again either way.
  const save = async (rules: AgentLandingRule[]): Promise<void> => {
    await attempt(dialogs, async () => accepted(await link.request('set-agent-landing-rules', projectId, rules)));
    loaded.reload();
  };
  return (
    <State of={loaded}>
      {(read) => (
        <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          <Message text={startableAgents(read.agents).length || read.rules.length ? LANDING_HELP : NO_REVIEWER} />
          <Rules read={read} editing={{ ...read, dialogs, save }} focused={focused} />
        </box>
      )}
    </State>
  );
}

export function LandingRulesView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={LANDING_TITLE} tone="accent" />
      <Landing key={projectId} projectId={projectId} focused={focused} />
    </box>
  );
}
