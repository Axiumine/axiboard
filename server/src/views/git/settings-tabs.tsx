// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A repository's Git Graph settings, Git's user name and email, and the preferences of the graph for every repository.
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { useState, type ReactNode } from 'react';
import { Form } from '../../ui/form';
import type { FormValues } from '../../ui/form-model';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, State } from '../../ui/state';
import { attempt, refused } from './failure';
import { globalFields, globalPatch, repoFields, repoPatch, type Preferences } from './settings-model';

export interface TabProps {
  readonly id: string;
  readonly folder: string;
  readonly focused: boolean;
}

export function RepositoryTab({ id, folder, focused }: TabProps): ReactNode {
  const { link, dialogs } = useShell();
  const loaded = useLoaded(`git-config:${id}\n${folder}`, async (it) => refused((await it.request('get-git-graph-repo-config', id, folder)) as { error?: string; config?: RepoConfig }).config ?? {});
  const save = async (config: RepoConfig, values: FormValues): Promise<void> => {
    const patch = repoPatch(config, values);
    if (!Object.keys(patch).length) return;
    const saved = await attempt(dialogs, 'Repository settings', async () => refused(await link.request('set-git-graph-repo-config', id, folder, patch)));
    if (saved) dialogs.notice('Saved');
    loaded.reload();
  };
  const exportConfig = (): void =>
    void attempt(dialogs, 'Export', async () => {
      const answer = refused((await link.request('export-git-graph-repo-config', id, folder)) as { error?: string; path?: string });
      dialogs.notice(`Exported: ${answer.path ?? 'the configuration is in the repository'}`);
    });
  useKeys(focused, link.has('export-git-graph-repo-config') ? [{ key: 'ctrl+e', label: 'export', run: exportConfig }] : []);
  return <State of={loaded}>{(config) => <Form fields={repoFields(config)} focused={focused} onSubmit={(values) => void save(config, values)} />}</State>;
}

interface Identity {
  name?: string | null;
  email?: string | null;
}

type Details = { local?: Identity; global?: Identity };

export function UserTab({ id, folder, focused }: TabProps): ReactNode {
  const { link, dialogs } = useShell();
  const [all, setAll] = useState(false);
  const loaded = useLoaded(`git-user:${id}\n${folder}`, async (it) => refused((await it.request('get-git-graph-user-details', id, folder)) as { error?: string; details?: Details }).details ?? {});
  const save = async (values: FormValues): Promise<void> => {
    // An emptied field removes the setting.
    const params = { global: all, name: String(values['name']).trim() || null, email: String(values['email']).trim() || null };
    const saved = await attempt(dialogs, 'User details', async () => refused(await link.request('run-git-graph-action', id, folder, 'setUserDetails', params)));
    if (saved) dialogs.notice('Saved');
    loaded.reload();
  };
  useKeys(focused, [{ key: 'ctrl+a', label: all ? 'this repository' : 'all repositories', run: () => setAll(!all) }]);
  return (
    <State of={loaded}>
      {(details) => {
        const current = (all ? details.global : details.local) ?? {};
        return (
          <box flexDirection="column" flexGrow={1}>
            <Message text={all ? 'User Details of all repositories' : 'User Details of this repository'} tone="info" />
            <Form
              key={String(all)}
              focused={focused}
              onSubmit={(values) => void save(values)}
              fields={[
                { kind: 'text', id: 'name', label: 'User name', value: current.name ?? '' },
                { kind: 'text', id: 'email', label: 'Email', value: current.email ?? '' },
              ]}
            />
          </box>
        );
      }}
    </State>
  );
}

export function GlobalTab({ focused }: Readonly<{ focused: boolean }>): ReactNode {
  const { link, dialogs } = useShell();
  const loaded = useLoaded('git-preferences', async (it) => refused((await it.request('get-git-graph-global-preferences')) as { error?: string; preferences?: Preferences }).preferences ?? {});
  const save = async (prefs: Preferences, values: FormValues): Promise<void> => {
    const saved = await attempt(dialogs, 'Global preferences', async () => {
      const patch = globalPatch(prefs, values);
      if (Object.keys(patch).length) refused(await link.request('set-git-graph-global-preferences', patch));
    });
    if (saved) dialogs.notice('Saved');
    loaded.reload();
  };
  const clear = (): void => void attempt(dialogs, 'Avatar cache', async () => refused(await link.request('clear-git-graph-avatar-cache')));
  useKeys(focused, link.has('clear-git-graph-avatar-cache') ? [{ key: 'ctrl+k', label: 'clear avatar cache', run: clear }] : []);
  return <State of={loaded}>{(prefs) => <Form fields={globalFields(prefs)} focused={focused} onSubmit={(values) => void save(prefs, values)} />}</State>;
}
