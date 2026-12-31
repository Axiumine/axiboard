// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings: what it runs with, what it may do and how it looks. Saved with ctrl+s.
import { useState, type ReactNode } from 'react';
import { useLoaded, useShell, useUnsaved } from '../../ui/hooks';
import { Form, State, type FormValues } from '../../ui/kit';
import { attempt } from '../../ui/attempt';
import { ask } from './data';
import { changeOf, settingsFields, type FormSources } from './settings-form';
import type { TabProps } from './tab-props';

function SettingsForm({ agent, focused, reload, sources }: Readonly<TabProps & { sources: FormSources }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const [values, setValues] = useState<FormValues>({});
  const changed = Object.keys(values).length > 0;
  useUnsaved(changed ? 'the settings of the agent' : null);
  const save = (filled: FormValues): Promise<boolean> =>
    attempt(dialogs, async () => {
      await ask(link, 'update-agent-profile', agent.id, changeOf(filled));
      setValues({});
      dialogs.notice('Saved');
      reload();
    });
  const fields = settingsFields(agent, values, sources);
  const keep = (all: FormValues, id: string): void => setValues((was) => ({ ...was, ...Object.fromEntries(Object.entries(all).filter(([key]) => key === id)) }));
  return <Form fields={fields} focused={focused} onChange={keep} onSubmit={(filled) => void save(filled)} onCancel={() => navigation.close()} />;
}

export function SettingsTab(props: TabProps): ReactNode {
  const loaded = useLoaded('agent-form', async (link): Promise<FormSources> => {
    const [toolSets, accounts] = await Promise.all([ask(link, 'get-agent-tool-sets'), link.has('get-claude-accounts') ? link.request('get-claude-accounts') : null]);
    return { toolSets, accounts: accounts?.accounts ?? [] };
  });
  return <State of={loaded}>{(sources) => <SettingsForm {...props} sources={sources} />}</State>;
}
