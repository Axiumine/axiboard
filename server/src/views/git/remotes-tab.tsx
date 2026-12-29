// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A repository's remotes: shown or not in the graph, fetched (with prune), added, edited and deleted.
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { useRef, type ReactNode } from 'react';
import { useKeys, useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { List } from '../../ui/list';
import { State } from '../../ui/state';
import { attempt, refused } from './failure';
import type { TabProps } from './settings-tabs';

interface Remote {
  name: string;
  url?: string;
}

interface Read {
  remotes: Remote[];
  config: RepoConfig;
}

function useRemotes({ id, folder }: TabProps): Loaded<Read> {
  return useLoaded(`git-remotes:${id}\n${folder}`, async (link) => {
    const remotes = (await link.request('get-git-graph-remotes', id, folder)).remotes ?? [];
    const answer = (await link.request('get-git-graph-repo-config', id, folder)) as { config?: RepoConfig };
    return { remotes, config: answer.config ?? {} };
  });
}

/** What the keys of the list do to a remote, or add one. */
function useRemoteActions({ id, folder }: TabProps, loaded: Loaded<Read>) {
  const { link, dialogs } = useShell();
  const act = async (title: string, actionId: string, params: Record<string, unknown>): Promise<void> => {
    const done = await attempt(dialogs, title, async () => refused(await link.request('run-git-graph-action', id, folder, actionId, params)));
    if (done) dialogs.notice(`${title}: done`);
    loaded.reload();
  };
  const ask = async (title: string, initial: string): Promise<string | null> => (await dialogs.prompt({ title, initial }))?.trim() || null;
  const edit = async (remote: Remote | null): Promise<void> => {
    const name = await ask('Name', remote?.name ?? '');
    const url = name && (await ask('URL', remote?.url ?? ''));
    if (!name || !url) return;
    await act(remote ? `Edit ${remote.name}` : 'Add remote', remote ? 'editRemote' : 'addRemote', remote ? { oldName: remote.name, newName: name, url } : { name, url });
  };
  const remove = async ({ name }: Remote): Promise<void> => {
    const sure = await dialogs.confirm({ title: 'Delete remote', text: `Delete the remote ${name}? Its remote branches leave the repository.`, yes: 'Delete', danger: true });
    if (sure) await act(`Delete ${name}`, 'deleteRemote', { name });
  };
  const fetch = (remote: Remote, prune: boolean): Promise<void> => {
    const config = loaded.data?.config ?? {};
    return act(`Fetch ${remote.name}`, 'fetchRemote', { remote: remote.name, prune: prune || config['fetchAndPrune'] === true, pruneTags: config['fetchAndPruneTags'] === true });
  };
  const show = async (remote: Remote): Promise<void> => {
    const hidden = loaded.data?.config.perRemoteVisibility ?? {};
    const patch = { perRemoteVisibility: { ...hidden, [remote.name]: hidden[remote.name] === false } };
    await attempt(dialogs, 'Repository settings', async () => refused(await link.request('set-git-graph-repo-config', id, folder, patch)));
    loaded.reload();
  };
  return { edit, remove, fetch, show };
}

export function RemotesTab(props: TabProps): ReactNode {
  const loaded = useRemotes(props);
  const actions = useRemoteActions(props, loaded);
  const current = useRef<string | null>(null);
  const run = (does: (remote: Remote) => unknown): void => {
    const remote = loaded.data?.remotes.find((one) => one.name === current.current);
    if (remote) void does(remote);
  };
  useKeys(props.focused, [
    { key: 'n', label: 'add', run: () => void actions.edit(null) },
    { key: 'e', label: 'edit', run: () => run(actions.edit) },
    { key: 'd', label: 'delete', run: () => run(actions.remove) },
    { key: 'f', label: 'fetch', run: () => run((remote) => actions.fetch(remote, false)) },
    { key: 'shift+f', label: 'fetch and prune', run: () => run((remote) => actions.fetch(remote, true)) },
    { key: 'space', label: 'show in graph', run: () => run(actions.show) },
  ]);
  return (
    <State of={loaded}>
      {({ remotes, config }) => (
        <List items={remotes} keyOf={(remote) => remote.name} row={(remote) => ({ title: remote.name, detail: remote.url, mark: config.perRemoteVisibility?.[remote.name] === false ? '[ ]' : '[x]' })} focused={props.focused} onSelect={(remote) => (current.current = remote.name)} empty="No remotes configured." />
      )}
    </State>
  );
}
