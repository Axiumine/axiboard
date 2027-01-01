// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A repository's remotes: shown or not in the graph, fetched in the desktop's Fetch Remote dialog (with prune), added
// and edited in its one form of name and address, and deleted.
import { validateRemoteName } from '@axiboard/shared/git-dialogs';
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { useRef, type ReactNode } from 'react';
import { useCopy } from '../../ui/clipboard';
import { useKeys, useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { List } from '../../ui/list';
import { State } from '../../ui/state';
import { runOnce, written, type ActionDialog } from './action-dialog';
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

/** The desktop's Add Remote and Edit Remote: one form. `done` is told once it went through. */
function remoteDialog(remote: Remote | null, done: (title: string) => void): ActionDialog {
  const title = remote ? `Edit Remote ${remote.name}` : 'Add Remote';
  return {
    title,
    yes: remote ? 'Save' : 'Add Remote',
    fields: () => [
      { kind: 'text', id: 'name', label: 'Name', value: remote?.name ?? '', placeholder: 'origin' },
      { kind: 'text', id: 'url', label: 'URL', value: remote?.url ?? '', placeholder: 'https://example.com/user/repo.git' },
    ],
    submit: async (values, acts) => {
      const name = written(values, 'name');
      const url = written(values, 'url');
      const problem = validateRemoteName(name) || (url ? '' : 'URL is required.');
      if (problem) return problem;
      const why = await (remote ? runOnce(acts, 'editRemote', { oldName: remote.name, newName: name, url }) : runOnce(acts, 'addRemote', { name, url }));
      if (why === null) done(title);
      return why;
    },
  };
}

/** What the keys of the list do to a remote with no form of its own. */
function useRemoteActions({ id, folder }: TabProps, loaded: Loaded<Read>) {
  const { link, dialogs } = useShell();
  const act = async (title: string, actionId: string, params: Record<string, unknown>): Promise<void> => {
    const done = await attempt(dialogs, title, async () => refused(await link.request('run-git-graph-action', id, folder, actionId, params)));
    if (done) dialogs.notice(`${title}: done`);
    loaded.reload();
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
  return { remove, show };
}

/** The dialogs over the list: Fetch Remote, Add Remote and Edit Remote. */
function useRemoteDialogs({ id, folder }: TabProps, after: () => void) {
  const { link, dialogs } = useShell();
  const copy = useCopy();
  const runner = useRunner(id, after);
  const slot = useActionSlot(runner.cancelOwn);
  // Nothing here asks anything of what is checked out.
  const show = (dialog: ActionDialog): void => slot.show(dialog, actsOn({ link, dialogs, runner, copy, id, folder, seen: { branch: null, head: '' } }, dialog.yes));
  const fetchFrom = async ({ name }: Remote): Promise<void> => show(fetchRemoteDialog(await readRemoteFacts({ link, id, folder, hg: false }), name));
  const edit = (remote: Remote | null): void => show(remoteDialog(remote, (title) => dialogs.notice(`${title}: done`)));
  return { runner, slot, fetchFrom, edit };
}

export function RemotesTab(props: TabProps): ReactNode {
  const loaded = useRemotes(props);
  const actions = useRemoteActions(props, loaded);
  const over = useRemoteDialogs(props, loaded.reload);
  const live = props.focused && !over.slot.open;
  const current = useRef<string | null>(null);
  const run = (does: (remote: Remote) => unknown): void => {
    const remote = loaded.data?.remotes.find((one) => one.name === current.current);
    if (remote) void does(remote);
  };
  useKeys(live, [
    { key: 'n', label: 'add', run: () => over.edit(null) },
    { key: 'e', label: 'edit', run: () => run(over.edit) },
    { key: 'd', label: 'delete', run: () => run(actions.remove) },
    { key: 'f', label: 'fetch…', run: () => run(over.fetchFrom) },
    { key: 'space', label: 'show in graph', run: () => run(actions.show) },
    // What the line over the list says can be cancelled.
    ...(over.runner.running ? [{ key: 'x', run: over.runner.cancel }] : []),
  ]);
  return (
    <>
      <RunningLine running={over.runner.running} />
      {over.slot.panel(props.focused)}
      {over.slot.open ? null : (
        <State of={loaded}>
          {({ remotes, config }) => (
            <List items={remotes} keyOf={(remote) => remote.name} row={(remote) => ({ title: remote.name, detail: remote.url, mark: config.perRemoteVisibility?.[remote.name] === false ? '[ ]' : '[x]' })} focused={live} onSelect={(remote) => (current.current = remote.name)} empty="No remotes configured." />
          )}
        </State>
      )}
    </>
  );
}
