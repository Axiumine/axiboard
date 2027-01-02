// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Branch", in the heading of the changes: all that the checked-out branch has more than its main branch, committed or
// not, to read and comment. It is found in what was already fetched, with no network.
import { branchNote } from '@axiboard/shared/git-branch-note';
import type { Repository } from '@axiboard/shared/remote/dto-git';
import type { ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { turnDiffLayout } from '../../ui/diff-layout';
import { escapeIsHeld, useKeys, useShell } from '../../ui/hooks';
import { List } from '../../ui/list';
import { plainText } from '../../ui/plain-text';
import { Split } from '../../ui/split';
import { Message } from '../../ui/state';
import { whoKeys } from '../agents/file-agents';
import { BranchDiff } from './branch-diff';
import { branchRowOf } from './branch-rows';
import { useBranchState, type BranchState } from './branch-state';
import { CommentPane } from './comment-pane';
import { useComments, useReread } from './comments-data';
import { ScopeBar } from './scope-bar';

export interface BranchPaneProps {
  readonly projectId: string;
  readonly repo: Repository;
  /** Said where the project has several repositories. */
  readonly name: string | undefined;
  readonly focused: boolean;
  readonly onUncommitted: () => void;
  readonly onComments: () => void;
}

function noteOf({ listing, loaded }: BranchState): string {
  const read = listing ? { base: listing.base, count: listing.changes.length } : null;
  return plainText(branchNote(read, loaded.error ?? '', listing?.left ?? 0));
}

const comment = (state: BranchState, key: string): void => state.set({ side: 'right', commenting: { key } });

function commentKeys(state: BranchState): KeyBinding[] {
  const { file } = state;
  return file ? [{ key: 'c', label: 'comment', run: () => comment(state, file.key) }] : [];
}

/** The keys of the list of files: nothing of them stages, discards or edits. */
function useListKeys({ focused, repo, onUncommitted, onComments }: BranchPaneProps, state: BranchState, count: number): void {
  const { link, navigation } = useShell();
  const { file } = state;
  const who = file && link.has('get-file-sessions') ? [whoKeys(navigation, `${repo.path}/${file.change.path}`)] : [];
  useKeys(focused && state.side === 'left', [
    { key: 'u', label: 'uncommitted', run: onUncommitted },
    { key: 'escape', run: onUncommitted },
    ...commentKeys(state),
    ...(count ? [{ key: 'n', label: `comments (${count})`, run: onComments }] : []),
    ...who,
    { key: 'right', label: 'diff', run: () => state.set({ side: 'right' }) },
    { key: 't', label: 'tree', run: state.toggleTree },
    { key: 'v', label: 'split', run: turnDiffLayout },
    { key: 'r', label: 'refresh', run: state.loaded.reload },
  ]);
}

function useDiffKeys(focused: boolean, state: BranchState): void {
  const back = (): void => state.set({ side: 'left' });
  useKeys(focused && state.side === 'right' && !state.commenting, [
    ...commentKeys(state),
    { key: 'left', label: 'list', run: back },
    {
      key: 'escape',
      label: 'back',
      run: () => {
        if (!escapeIsHeld()) back();
      },
    },
  ]);
}

function Right({ props, state }: Readonly<{ props: BranchPaneProps; state: BranchState }>): ReactNode {
  const { projectId, repo, focused, onComments } = props;
  const { file, listing, commenting } = state;
  if (!file || !listing) return null;
  const at = { id: projectId, repo: repo.path };
  const { change } = file;
  const live = focused && state.side === 'right';
  if (!commenting) return <BranchDiff key={change.path} at={at} base={listing.base.commit} change={change} focused={live} onFile={state.away} />;
  const diff = (): void => state.set({ commenting: null });
  const list = (): void => state.set({ commenting: null, side: 'left' });
  return <CommentPane key={change.path} at={at} path={change.path} from={change.oldPath} where="branch" open={commenting.open} focused={live} onBack={diff} onList={list} onComments={onComments} />;
}

export function BranchPane(props: BranchPaneProps): ReactNode {
  const { projectId, repo, name, focused, onUncommitted, onComments } = props;
  const state = useBranchState(projectId, repo);
  const { kept, store } = useComments(projectId);
  useReread(store);
  const count = kept.filter((one) => one.repo === repo.path).length;
  useListKeys(props, state, count);
  useDiffKeys(focused, state);
  const scope = (isBranch: boolean): void => {
    if (!isBranch) onUncommitted();
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <ScopeBar isBranch repo={name} comments={count} onScope={scope} onComments={onComments} />
      <Message text={noteOf(state)} tone={state.loaded.error === null ? 'muted' : 'danger'} />
      <Split
        side={state.side}
        onSide={(side) => state.set({ side })}
        left={<List items={state.rows} keyOf={(one) => one.key} row={branchRowOf} focused={focused && state.side === 'left'} selected={state.selected} onSelect={(one) => state.select(one.key)} onOpen={state.open} />}
        right={<Right props={props} state={state} />}
      />
    </box>
  );
}
