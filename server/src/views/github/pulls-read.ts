// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists of one or several repositories: the open pull requests of each, read whole, and its closed and merged ones a
// page at a time. A repository that cannot be read says why, keeps what was read of it, and the others stay.
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { OpenListing, PageListing, PageState, PullRequest } from '@axiboard/shared/remote/dto-review';
import { useRef } from 'react';
import type { Link } from '../../link/link';
import { messageOf, useLoaded, type Loaded } from '../../ui/hooks';
import { withRemote } from '../forges/repo';
import { answered, type Succeeded } from '../forges/text';

const UNREADABLE = 'The pull requests could not be read';
/** The most GitHub gives in one page. */
const MOST = 100;

/** The open pull requests of one repository, or why they could not be read. */
export interface OpenList {
  readonly folder: string;
  readonly listing: OpenListing | null;
  readonly error: string | null;
}

/** The closed and merged ones read so far of one repository. */
export interface PagedList {
  readonly folder: string;
  readonly items: readonly PullRequest[];
  readonly hasMore: boolean;
  readonly error: string | null;
}

const keyOf = ({ folder, remote }: RepoRef): string => `${folder}\n${remote ?? ''}`;

async function openOf(link: Link, ref: RepoRef): Promise<OpenList> {
  try {
    const listing = answered(await link.request('get-pull-requests', ref.projectId, ref.folder, withRemote(ref, {})), UNREADABLE);
    return { folder: ref.folder, listing, error: null };
  } catch (error) {
    return { folder: ref.folder, listing: null, error: messageOf(error) };
  }
}

export function useOpenLists(refs: readonly RepoRef[]): Loaded<OpenList[]> {
  // The last list read of each: a read that fails leaves it on screen.
  const last = useRef(new Map<string, OpenListing>());
  const keeping = async (link: Link, ref: RepoRef): Promise<OpenList> => {
    const list = await openOf(link, ref);
    if (list.listing) last.current.set(keyOf(ref), list.listing);
    return { ...list, listing: last.current.get(keyOf(ref)) ?? null };
  };
  return useLoaded(`pull-lists ${refs.map(keyOf).join('\n')}`, (link) => Promise.all(refs.map((ref) => keeping(link, ref))), ['chosen-remote-changed']);
}

interface Cache {
  readonly items: PullRequest[];
  cursor: string | null;
  hasMore: boolean;
  read: number;
}

/** What is kept of one list. */
interface Slot {
  cache: Cache;
  /** How many pages of it are wanted. */
  wanted: number;
  /** It is to be read from its start, at least this long; null while it is not. */
  refill: number | null;
  /** Its reads, one after the other: two at once would add a page twice. */
  queue: Promise<unknown>;
}

const emptyCache = (hasMore: boolean): Cache => ({ items: [], cursor: null, hasMore, read: 0 });

const listOf = (ref: RepoRef, { items, hasMore }: Cache, error: string | null): PagedList => ({ folder: ref.folder, items: [...items], hasMore, error });

interface Wanted {
  readonly states: PageState[];
  /** How many a page holds. */
  readonly size: number;
}

/** Reads the pages that are wanted and not read yet. */
async function pagesOf(link: Link, ref: RepoRef, cache: Cache, { states, size, pages }: Wanted & { readonly pages: number }): Promise<PagedList> {
  let failed: string | null = null;
  try {
    while (cache.read < pages && cache.hasMore) {
      const after = cache.cursor ? { after: cache.cursor } : {};
      const answer: Succeeded<PageListing> = answered(await link.request('get-pull-requests-page', ref.projectId, ref.folder, withRemote(ref, { states, first: size, ...after })), UNREADABLE);
      cache.items.push(...(answer.items ?? []));
      cache.cursor = answer.endCursor ?? null;
      cache.hasMore = !!answer.hasNextPage && cache.cursor !== null;
      cache.read += 1;
    }
  } catch (error) {
    failed = messageOf(error);
  }
  return listOf(ref, cache, failed);
}

/** One reading of a list: its next pages; or, read anew, one page as long as it was, in its place once it has come. */
async function readSlot(link: Link, ref: RepoRef, slot: Slot, { states, size }: Wanted): Promise<PagedList> {
  if (slot.refill === null) return pagesOf(link, ref, slot.cache, { states, size, pages: slot.wanted });
  const fresh = emptyCache(states.length > 0);
  const list = await pagesOf(link, ref, fresh, { states, size: Math.min(MOST, Math.max(size, slot.refill)), pages: 1 });
  if (list.error !== null) return listOf(ref, slot.cache, list.error);
  slot.cache = fresh;
  slot.refill = null;
  return list;
}

export interface PagedLists extends Loaded<PagedList[]> {
  /** Reads one more page of these repositories. */
  readonly more: (folders: readonly string[]) => void;
  /** Reads them anew. */
  readonly again: () => void;
}

/**
 * `size` is how many the next page holds, and with no state nothing is read. A page read stays: another size reads
 * nothing anew, as on the desktop.
 */
export function usePagedLists(refs: readonly RepoRef[], states: PageState[], size: number): PagedLists {
  const slots = useRef(new Map<string, Slot>());
  const slotOf = (ref: RepoRef): Slot => {
    const at = `${keyOf(ref)} ${states.join()}`;
    const slot = slots.current.get(at) ?? { cache: emptyCache(states.length > 0), wanted: 1, refill: null, queue: Promise.resolve() };
    slots.current.set(at, slot);
    return slot;
  };
  const key = `pull-pages ${refs.map(keyOf).join('\n')} ${states.join()}`;
  const loaded = useLoaded(
    key,
    (link) =>
      Promise.all(
        refs.map((ref) => {
          const slot = slotOf(ref);
          const read = slot.queue.then(() => readSlot(link, ref, slot, { states, size }));
          slot.queue = read;
          return read;
        }),
      ),
    ['chosen-remote-changed'],
  );
  const more = (folders: readonly string[]): void => {
    // One page at a time, as the desktop's button.
    if (loaded.loading) return;
    for (const slot of refs.filter((ref) => folders.includes(ref.folder)).map(slotOf)) slot.wanted = slot.cache.read + 1;
    loaded.reload();
  };
  const again = (): void => {
    // With a queue of its own: a read that hangs holds no other.
    for (const [at, { cache }] of slots.current) slots.current.set(at, { cache, wanted: 1, refill: cache.items.length, queue: Promise.resolve() });
    loaded.reload();
  };
  return { ...loaded, more, again };
}
