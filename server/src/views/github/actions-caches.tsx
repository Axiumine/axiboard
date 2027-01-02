// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The caches of a repository: filtered by the start of their key and by branch, sorted either way, a page at a time.
import { useState, type ReactNode } from 'react';
import { formatBytes } from '@axiboard/shared/actions-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { Cache, CachesAnswer } from '@axiboard/shared/remote/dto-actions';
import { useKeys, useLoaded } from '../../ui/hooks';
import { List, Message, plainText, State, type ListRow } from '../../ui/kit';
import { withRemote } from '../forges/repo';
import { answered, joined, plural, when, type Succeeded } from '../forges/text';
import { askedEdit, useActionsContext, type ActionsContext } from './actions-data';

const SORTS = [
  { id: 'last_accessed_at', title: 'Last used' },
  { id: 'created_at', title: 'Created' },
  { id: 'size_in_bytes', title: 'Size' },
] as const;

type Sort = (typeof SORTS)[number]['id'];

interface Wanted {
  readonly sort: Sort;
  readonly direction: 'asc' | 'desc';
  readonly key: string;
  /** The branch, without refs/heads/. */
  readonly branch: string;
  readonly page: number;
}

const FIRST: Wanted = { sort: 'last_accessed_at', direction: 'desc', key: '', branch: '', page: 1 };

const paramsOf = ({ sort, direction, key, branch, page }: Wanted) => ({ sort, direction, page, ...(key ? { key } : {}), ...(branch ? { ref: `refs/heads/${branch}` } : {}) });

const cacheRow = (cache: Cache): ListRow => ({ title: plainText(cache.key), detail: joined(cache.ref.replace(/^refs\/heads\//, ''), formatBytes(cache.size), cache.lastAccessedAt && `used ${when(cache.lastAccessedAt)}`) });

const deleteCache = (context: ActionsContext, cache: Cache) => askedEdit(context, { title: 'Delete cache?', text: `${cache.key}\n\nThe next run that needs it builds it again.`, yes: 'Delete cache' }, { kind: 'delete-cache', cacheId: cache.id });

type Change = (next: Partial<Wanted>) => void;

async function askSort({ dialogs }: ActionsContext, wanted: Wanted, change: Change): Promise<void> {
  const chosen = await dialogs.pick({ title: 'Sort by', choices: [...SORTS], initial: wanted.sort });
  const sort = SORTS.find((one) => one.id === chosen)?.id;
  if (sort) change({ sort });
}

async function askText({ dialogs }: ActionsContext, asked: { title: string; label: string; initial: string }, put: (text: string) => void): Promise<void> {
  const text = await dialogs.prompt({ ...asked, verb: 'filter' });
  if (text !== null) put(text.trim());
}

function useCacheKeys({ focused, context, wanted, change, reload }: Readonly<{ focused: boolean; context: ActionsContext; wanted: Wanted; change: Change; reload: () => void }>): void {
  const key = { title: 'Filter caches by key', label: 'Caches whose key starts with this', initial: wanted.key };
  const branch = { title: 'Branch', label: 'Caches of one branch', initial: wanted.branch };
  useKeys(focused, [
    { key: 's', label: 'sort', run: () => void askSort(context, wanted, change) },
    { key: 'd', label: 'order', run: () => change({ direction: wanted.direction === 'desc' ? 'asc' : 'desc' }) },
    { key: 'f', label: 'key', run: () => void askText(context, key, (text) => change({ key: text })) },
    { key: 'b', label: 'branch', run: () => void askText(context, branch, (text) => change({ branch: text })) },
    { key: 'r', label: 'read again', run: reload },
  ]);
}

const pagesOf = (answer: Succeeded<CachesAnswer>): number => Math.max(1, Math.ceil(answer.total / answer.perPage));

function filterText({ key, branch, direction }: Wanted): string {
  return joined(key && `Key: ${key}`, branch && `Branch: ${branch}`, direction === 'desc' ? 'Newest/largest first' : 'Oldest/smallest first');
}

function countOf(answer: Succeeded<CachesAnswer>): string {
  const pages = pagesOf(answer);
  const held = answer.usage ? `${plural(answer.usage.count, 'cache')} · ${formatBytes(answer.usage.size)} in all` : plural(answer.total, 'cache');
  return joined(held, pages > 1 && `Page ${answer.page} of ${pages}`);
}

export function Caches({ repo, focused }: Readonly<{ repo: RepoRef; focused: boolean }>): ReactNode {
  const [wanted, setWanted] = useState(FIRST);
  const params = paramsOf(wanted);
  const caches = useLoaded(`caches ${JSON.stringify(params)}`, async (link) => answered(await link.request('get-actions-caches', repo.projectId, repo.folder, withRemote(repo, params)), 'The caches could not be read.'));
  const context = useActionsContext(repo, caches.reload);
  // Another filter or order starts at its first page.
  const change: Change = (next) => setWanted((was) => ({ ...was, page: 1, ...next }));
  useCacheKeys({ focused, context, wanted, change, reload: caches.reload });
  const last = !caches.data || caches.data.page >= pagesOf(caches.data);
  useKeys(focused, [...(last ? [] : [{ key: ']', label: 'next page', run: () => change({ page: wanted.page + 1 }) }]), ...(wanted.page > 1 ? [{ key: '[', label: 'previous', run: () => change({ page: wanted.page - 1 }) }] : [])]);
  const empty = wanted.key || wanted.branch ? 'No caches match.' : 'This repository has no caches.';
  return (
    <>
      <Message text="Caches (enter deletes one)" tone="text" />
      <Message text={filterText(wanted)} />
      <State of={caches}>
        {(answer) => (
          <>
            <Message text={countOf(answer)} />
            <List items={answer.caches} keyOf={(cache) => String(cache.id)} row={cacheRow} focused={focused} onOpen={(cache) => void deleteCache(context, cache)} filterable empty={empty} />
          </>
        )}
      </State>
    </>
  );
}
