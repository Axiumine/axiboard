// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A repository's remotes: shown or not in the graph, fetched in the desktop's Fetch Remote dialog (with prune), added,
// edited and deleted.
import { validateRemoteName } from '@axiboard/shared/git-dialogs';
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { useRef, type ReactNode } from 'react';
import type { Dialogs } from '../../ui/contract';
import { useCopy } from '../../ui/clipboard';
import { useKeys, useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { List } from '../../ui/list';
import { State } from '../../ui/state';
import { actsOn } from './acts';
import { fetchRemoteDialog } from './branch-dialogs';
import { attempt, refused } from './failure';
import { readRemoteFacts } from './menu-facts';
import { useRunner } from './runner';
import { RunningLine } from './running-line';
import type { TabProps } from './settings-tabs';
import { useActionSlot } from './use-action-slot';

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
    const remotes = refused(await link.request('get-git-graph-remotes', id, folder)).remotes ?? [];
    const answer = refused(await link.request('get-git-graph-repo-config', id, folder));
    return { remotes, config: answer.config ?? {} };
  });
}

/** The name and the address of a remote, asked one after the other; null when one is left empty or the name is not taken. */
async function askRemote(dialogs: Dialogs, remote: Remote | null): Promise<{ name: string; url: string } | null> {
  const ask = async (title: string, initial: string): Promise<string | null> => (await dialogs.prompt({ title, initial }))?.trim() || null;
  const name = await ask('Name', remote?.name ?? '');
  if (!name) return null;
  const invalid = validateRemoteName(name);
  if (invalid) {
    dialogs.notice(invalid, 'error');
    return null;
  }
  const url = await ask('URL', remote?.url ?? '');
  return url ? { name, url } : null;
}

/** What the keys of the list do to a remote, or add one. */
function useRemoteActions({ id, folder }: TabProps, loaded: Loaded<Read>) {
  const { link, dialogs } = useShell();
  const act = async (title: string, actionId: string, params: Record<string, unknown>): Promise<void> => {
    const done = await attempt(dialogs, title, async () => refused(await link.request('run-git-graph-action', id, folder, actionId, params)));
    if (done) dialogs.notice(`${title}: done`);
    loaded.reload();
  };
  const edit = async (remote: Remote | null): Promise<void> => {
    const said = await askRemote(dialogs, remote);
    if (!said) return;
    if (remote) await act(`Edit ${remote.name}`, 'editRemote', { oldName: remote.name, newName: said.name, url: said.url });
    else await act('Add remote', 'addRemote', said);
  };
  const remove = async ({ name }: Remote): Promise<void> => {
    const sure = await dialogs.confirm({ title: 'Delete Remote', text: `Delete remote "${name}"? This does not delete the remote repository itself, only this local reference to it.`, yes: 'Delete Remote', danger: true });
    if (sure) await act(`Delete ${name}`, 'deleteRemote', { name });
  };

  const show = async (remote: Remote): Promise<void> => {
    const hidden = loaded.data?.config.perRemoteVisibility ?? {};
    const patch = { perRemoteVisibility: { ...hidden, [remote.name]: hidden[remote.name] === false } };
    await attempt(dialogs, 'Repository settings', async () => refused(await link.request('set-git-graph-repo-config', id, folder, patch)));
    loaded.reload();
  };
  return { edit, remove, show };
}

/** The Fetch Remote dialog over the list. */
function useFetch({ id, folder }: TabProps, after: () => void) {
  const { link, dialogs } = useShell();
  const copy = useCopy();
  const runner = useRunner(id, after);
  const slot = useActionSlot(runner.cancel);
  const open = async ({ name }: Remote): Promise<void> => {
    const dialog = fetchRemoteDialog(await readRemoteFacts({ link, id, folder, hg: false }), name);
    // A fetch asks nothing of what is checked out.
    slot.show(dialog, actsOn({ link, dialogs, runner, copy, id, folder, seen: { branch: null, head: '' } }, dialog.yes));
  };
  return { runner, slot, open };
}

export function RemotesTab(props: TabProps): ReactNode {
  const loaded = useRemotes(props);
  const actions = useRemoteActions(props, loaded);
  const fetch = useFetch(props, loaded.reload);
  const live = props.focused && !fetch.slot.open;
  const current = useRef<string | null>(null);
  const run = (does: (remote: Remote) => unknown): void => {
    const remote = loaded.data?.remotes.find((one) => one.name === current.current);
    if (remote) void does(remote);
  };
  useKeys(live, [
    { key: 'n', label: 'add', run: () => void actions.edit(null) },
    { key: 'e', label: 'edit', run: () => run(actions.edit) },
    { key: 'd', label: 'delete', run: () => run(actions.remove) },
    { key: 'f', label: 'fetch…', run: () => run(fetch.open) },
    { key: 'space', label: 'show in graph', run: () => run(actions.show) },
  ]);
  return (
    <>
      <RunningLine running={fetch.runner.running} />
      {fetch.slot.panel(props.focused)}
      {fetch.slot.open ? null : (
        <State of={loaded}>
          {({ remotes, config }) => (
            <List items={remotes} keyOf={(remote) => remote.name} row={(remote) => ({ title: remote.name, detail: remote.url, mark: config.perRemoteVisibility?.[remote.name] === false ? '[ ]' : '[x]' })} focused={live} onSelect={(remote) => (current.current = remote.name)} empty="No remotes configured." />
          )}
        </State>
      )}
    </>
  );
}
