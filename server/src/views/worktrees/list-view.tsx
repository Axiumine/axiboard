// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Worktrees: every worktree of the project's repositories with the sessions running in each; new, remove (one or
// several, the merged ones), move, lock, prune, repair, attach, settings.
import { findWorktree, summaryText } from '@axiboard/shared/worktree-list';
import type { WorktreeListing } from '@axiboard/shared/remote/dto-git';
import { useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useCopy } from '../../ui/clipboard';
import type { ViewProps } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { List } from '../../ui/list';
import { takeOrder, useOrder } from '../../ui/orders';
import { outputText } from '../../ui/plain-text';
import { PreferencesContext } from '../../ui/preferences';
import { Message, State } from '../../ui/state';
import { useVcs, type Versions } from '../git/vcs';
import { useWorktrees, type Worktrees } from './data';
import { open, useListKeys, type ListKeys } from './keys';
import { useListState, type ListStore } from './list-state';
import type { Ops, Status } from './ops';
import { Panels } from './panels';
import { listRowOf, worktreeRows, type Row } from './rows';
import { projectOf } from '../../ui/target';

const TONES = { busy: 'warning', ok: 'ok', error: 'danger' } as const;

function StatusLine({ status }: Readonly<{ status: Status | null }>): ReactNode {
  if (!status) return null;
  const lines = outputText(status.output ?? '')
    .trimEnd()
    .split('\n');
  const output = lines.slice(status.whole ? 0 : -6).join('\n');
  return (
    <box flexDirection="column" flexShrink={0}>
      <Message text={status.text} tone={TONES[status.kind]} />
      {output ? <Message text={output} /> : null}
    </box>
  );
}

interface Body {
  readonly listing: WorktreeListing;
  readonly worktrees: Worktrees;
  readonly versions: Versions;
  readonly state: ListStore;
  readonly projectId: string;
  readonly focused: boolean;
}

function useBody({ listing, worktrees, versions, state, projectId, focused }: Body) {
  const { link, dialogs, navigation } = useShell();
  const copy = useCopy();
  const preferences = useContext(PreferencesContext);
  const ops: Ops = { link, dialogs, id: versions.id, homeDir: listing.homeDir, say: (status) => state.set({ status }), reload: worktrees.listing.reload };
  const rows = useMemo(() => worktreeRows(listing, { query: '', filter: state.filter, running: worktrees.running }), [listing, state.filter, worktrees.running]);
  const row = rows.find((one) => one.key === state.selected) ?? rows[0];
  const keys: ListKeys = {
    focused,
    acting: {
      ops,
      projectId,
      state,
      listing,
      navigation,
      copy: (text) => {
        copy(text);
      },
      preferences,
    },
    row,
    running: worktrees.running,
    refresh: worktrees.listing.reload,
    versions,
  };
  return { ops, rows, keys };
}

/**
 * "New worktree…" of the palette, on the repository chosen there. It is named by its folder, which may be one of the
 * repository's worktrees.
 */
function useAskedCreate(focusOn: ViewProps['target']['focusOn'], { listing, state }: Pick<Body, 'listing' | 'state'>): void {
  const { dialogs } = useShell();
  useOrder(focusOn, 'create', true, (path) => {
    const repo = listing.repositories.find((one) => one.mainPath === path) ?? findWorktree(listing.repositories, path)?.repo;
    if (repo) state.set({ panel: { kind: 'create', repo: repo.mainPath } });
    else dialogs.notice('That repository is not in this project any more', 'error');
  });
}

function Listing(props: Body & { readonly focusOn: ViewProps['target']['focusOn'] }): ReactNode {
  const { listing, worktrees, versions, state, projectId, focused, focusOn } = props;
  useAskedCreate(focusOn, props);
  const { ops, rows, keys } = useBody(props);
  useListKeys(keys);
  const listed = state.panel.kind === 'list';
  const drawn = { listing, running: worktrees.running, ticked: state.ticked };
  const textOf = (row: Row) => listRowOf(row, drawn);
  return (
    <>
      {listed ? null : <Panels ops={ops} state={state} listing={listing} running={worktrees.running} projectId={projectId} vcs={versions.vcs} focused={focused} />}
      <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} visible={listed}>
        <Message text={[summaryText(listing.repositories), state.filter === 'all' ? '' : `filtered: ${state.filter}`].filter(Boolean).join(' · ')} />
        <List items={rows} keyOf={(row) => row.key} row={textOf} focused={focused && listed} filterable onSelect={(row) => state.set({ selected: row.key })} onOpen={(row) => open(keys, row)} empty="No worktrees" />
      </box>
    </>
  );
}

/** Another view may ask for Remove merged: of the folder's repository, else the first. */
function useAskedPanel(target: ViewProps['target'], listing: WorktreeListing | undefined, state: ListStore): void {
  const asked = !!target.focusOn?.['merged'] && !!listing;
  useEffect(() => {
    const repo = listing?.repositories.find((one) => one.mainPath === target.folder) ?? listing?.repositories[0];
    // An order of a button: Back to this view does not open it again.
    if (asked && repo && takeOrder(target.focusOn, 'merged')) state.set({ panel: { kind: 'merged', repo: repo.mainPath } });
    // Once, when the worktrees are first read.
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps -- the listing read again opens nothing again
}

export function WorktreesView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const versions = useVcs(projectId);
  const worktrees = useWorktrees(versions);
  const state = useListState();
  useAskedPanel(target, worktrees.listing.data, state);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <StatusLine status={state.status} />
      {projectId ? <State of={worktrees.listing}>{(listing) => <Listing listing={listing} worktrees={worktrees} versions={versions} state={state} projectId={projectId} focused={focused} focusOn={target.focusOn} />}</State> : <Message text="Choose a project." />}
    </box>
  );
}
