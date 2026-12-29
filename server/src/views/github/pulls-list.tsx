// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull requests of a repository: the filter, the list newest first, more of the closed and merged ones.
import { useEffect, useState, type ReactNode } from 'react';
import { badges, DEFAULT_FILTER, emptyText, filterLabel, mergeLists, pageStates, PR_FILTERS, prStatus, summaryText, whenText, type PrFilterKey } from '@axiboard/shared/pulls-list-model';
import type { OpenListing, PullRequest } from '@axiboard/shared/remote/dto-review';
import { useKeys, useShell } from '../../ui/hooks';
import { List, Message, State, type ListRow, type Tone } from '../../ui/kit';
import { pickMany } from '../forges/dialogs';
import { useRemotes, type Repo } from '../forges/repo';
import { joined, when } from '../forges/text';
import { pullMenu, type PullContext } from './pull-actions';
import { usePullContext } from './pull-context';
import { useOpenPulls, usePagedPulls, type PagedPulls } from './pulls-data';

const MARKS: Record<PrFilterKey, { mark: string; tone: Tone }> = { open: { mark: '●', tone: 'ok' }, draft: { mark: '○', tone: 'muted' }, closed: { mark: '✕', tone: 'danger' }, merged: { mark: '◆', tone: 'accent' } };

const rowOf = (pr: PullRequest): ListRow => ({
  ...MARKS[prStatus(pr)],
  title: `#${pr.number} ${pr.title}`,
  detail: joined(
    pr.author,
    `${pr.head} → ${pr.base}`,
    whenText(pr, (iso) => when(iso)),
    ...badges(pr).map((badge) => badge.text),
  ),
});

export interface PullListProps {
  /** Counts up each time the list is to be read again from outside it. */
  readonly changed?: number;
  readonly repo: Repo;
  readonly focused: boolean;
  readonly onOpen: (pr: PullRequest) => void;
  readonly onNew: () => void;
}

function useFilter(): { filter: readonly PrFilterKey[]; choose: () => Promise<void> } {
  const { dialogs } = useShell();
  const [filter, setFilter] = useState<readonly PrFilterKey[]>(DEFAULT_FILTER);
  const choose = async (): Promise<void> => {
    const chosen = await pickMany(
      dialogs,
      'Show pull requests',
      PR_FILTERS.map(({ key, label }) => ({ id: key, title: label })),
      filter,
    );
    // The last choice stays on: a list of nothing is no list.
    if (chosen?.size) setFilter(PR_FILTERS.map(({ key }) => key).filter((key) => chosen.has(key)));
  };
  return { filter, choose };
}

interface ListKeys {
  readonly props: PullListProps;
  readonly context: PullContext;
  readonly selected: PullRequest | undefined;
  readonly paged: PagedPulls;
  readonly reload: () => void;
  readonly filter: () => Promise<void>;
}

function useListKeys({ props, context, selected, paged, reload, filter }: ListKeys): void {
  useKeys(props.focused, [
    { key: 'f', label: 'show', run: () => void filter() },
    { key: 'n', label: 'new', run: props.onNew },
    { key: 'r', label: 'read again', run: reload },
    ...(selected ? [{ key: '.', label: 'actions', run: () => void pullMenu(context, selected) }] : []),
    ...(paged.data?.hasMore ? [{ key: 'm', label: 'load more', run: paged.more }] : []),
  ]);
}

interface ListedProps extends PullListProps {
  readonly listing: OpenListing;
  readonly reload: () => void;
}

function Listed({ listing, reload, ...props }: ListedProps): ReactNode {
  const { repo, focused, onOpen } = props;
  const { filter, choose } = useFilter();
  const paged = usePagedPulls(repo.ref, pageStates(filter));
  const [selected, setSelected] = useState<PullRequest>();
  const items = mergeLists(listing.items ?? [], paged.data?.items ?? [], filter);
  const readAgain = (): void => {
    reload();
    paged.reload();
  };
  const context = usePullContext(repo.ref, listing.repo, readAgain);
  useListKeys({ props, context, selected: items.find((pr) => pr.number === selected?.number) ?? items[0], paged, reload: readAgain, filter: choose });
  return (
    <>
      <Message text={joined(summaryText(listing), `Show: ${filterLabel(filter)}`, paged.data?.hasMore && 'm loads more')} />
      {paged.error ? <Message text={`Error: ${paged.error}`} tone="danger" /> : null}
      <List items={items} keyOf={(pr) => String(pr.number)} row={rowOf} focused={focused} onSelect={setSelected} onOpen={onOpen} filterable empty={paged.loading ? 'Reading pull requests…' : emptyText(filter)} />
    </>
  );
}

export function PullList(props: PullListProps): ReactNode {
  const open = useOpenPulls(props.repo.ref);
  const { reload } = open;
  const { changed = 0 } = props;
  useEffect(() => {
    if (changed) reload();
  }, [changed, reload]);
  useRemotes(props.repo, open.data);
  useKeys(props.focused && !open.data, [{ key: 'r', label: 'read again', run: open.reload }]);
  return <State of={open}>{(listing) => <Listed {...props} listing={listing} reload={open.reload} />}</State>;
}
