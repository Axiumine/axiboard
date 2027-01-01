// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings: what it runs with, what it may do, how it looks and its weekly limit. Saved with ctrl+s.
import { BILLING_WORDS } from '@axiboard/shared/agents-roster-settings';
import { useState, type ReactNode } from 'react';
import { useLoaded, useShell, useUnsaved } from '../../ui/hooks';
import { Form, Message, State, type FormValues } from '../../ui/kit';
import { attempt } from '../../ui/attempt';
import { CliProblem } from '../sessions/cli-check';
import { useCodexModels } from '../sessions/codex-models';
import { ask, CHANGES, request } from './data';
import { useLogin } from './reads';
import { changeOf, settingsFields, type FormSources } from './settings-form';
import type { TabProps } from './tab-props';
import { weeklyTokensOf } from './weekly';

/** The account its sessions run on, and how a session there is paid, as the computer tells it. */
function Account({ agent }: Readonly<Pick<TabProps, 'agent'>>): ReactNode {
  const { id, cli, claudeConfigDir } = agent;
  const named = useLogin(cli, claudeConfigDir);
  const start = useLoaded(`agent-billing:${id}:${cli}:${claudeConfigDir}`, (link) => ask(link, 'check-agent-start', { profileId: id, projectId: null, projectPath: '' }));
  const login = named || 'Automatic account';
  const paid = start.data ? BILLING_WORDS[start.data.billing] : '';
  return <Message text={[`Account: ${login}`, paid].filter(Boolean).join(' · ')} />;
}

function SettingsForm({ agent, focused, reload, sources }: Readonly<TabProps & { sources: FormSources }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const [values, setValues] = useState<FormValues>({});
  const changed = Object.keys(values).length > 0;
  useUnsaved(changed ? 'the settings of the agent' : null);
  const save = (filled: FormValues): Promise<boolean> =>
    attempt(dialogs, async () => {
      const tokens = weeklyTokensOf(String(filled['weeklyLimit']));
      if (tokens === null) throw new Error('That is not a number of tokens.');
      await ask(link, 'update-agent-profile', agent.id, changeOf(filled));
      if ('weeklyLimit' in values) await request(link, 'set-agent-weekly-limit', agent.id, tokens);
      setValues({});
      dialogs.notice('Saved');
      reload();
    });
  const fields = settingsFields(agent, values, sources);
  const keep = (all: FormValues, id: string): void => setValues((was) => ({ ...was, ...Object.fromEntries(Object.entries(all).filter(([key]) => key === id)) }));
  return (
    <>
      <CliProblem runtime={String(values['cli'] ?? agent.cli)} />
      <Form fields={fields} focused={focused} onChange={keep} onSubmit={(filled) => void save(filled)} onCancel={() => navigation.close()} />
    </>
  );
}

export function SettingsTab(props: TabProps): ReactNode {
  const { agent } = props;
  const loaded = useLoaded('agent-form', async (link) => {
    const [toolSets, accounts] = await Promise.all([ask(link, 'get-agent-tool-sets'), link.has('get-claude-accounts') ? link.request('get-claude-accounts') : null]);
    return { toolSets, accounts: accounts?.accounts ?? [] };
  });
  const codex = useCodexModels();
  const usage = useLoaded(`agent-usage:${agent.id}`, (link) => request(link, 'get-agent-usage', agent.id), CHANGES);
  const codexModels = codex.map((model) => model.slug);
  const weeklyTokens = usage.data?.weeklyTokens ?? 0;
  return (
    <State of={loaded}>
      {(sources) => (
        <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          <Account agent={agent} />
          <SettingsForm {...props} sources={{ ...sources, codexModels, weeklyTokens }} />
        </box>
      )}
    </State>
  );
}
