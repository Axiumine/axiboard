// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions a search answers, a page at a time.
import { actionsOf } from '@axiboard/shared/activity-rows';
import type { ActivityPage, ActivitySearch } from '@axiboard/shared/activity-types';
import { useEffect, useState } from 'react';
import { accepted } from '../../ui/attempt';
import { useLoaded } from '../../ui/hooks';
import type { Link } from '../../link/link';

/** The first `count` pages of a search: each starts after the last action of the one before. */
async function readPages(link: Link, projectId: string, { search, count }: { search: ActivitySearch; count: number }): Promise<ActivityPage[]> {
  const pages: ActivityPage[] = [];
  let after: number | undefined;
  while (pages.length < count) {
    const page: ActivityPage = accepted(await link.request('search-activity', projectId, after === undefined ? search : { ...search, after }));
    pages.push(page);
    after = page.actions.at(-1)?.id;
    if (!page.more || after === undefined) break;
  }
  return pages;
}

export function useActions(projectId: string, search: ActivitySearch) {
  const [count, setCount] = useState(1);
  const key = `actions:${projectId}:${JSON.stringify(search)}`;
  const loaded = useLoaded(key, (link) => readPages(link, projectId, { search, count }), ['activity-changed']);
  const { reload } = loaded;
  useEffect(() => setCount(1), [key]);
  useEffect(() => {
    if (count > 1) reload();
  }, [count]); // eslint-disable-line react-hooks/exhaustive-deps -- a new page only: a new search reads by itself
  const pages = loaded.data;
  return {
    ...loaded,
    actions: actionsOf(pages),
    // Reads the next page; null when there is no more.
    more: pages?.at(-1)?.more === true ? () => setCount((was) => was + 1) : null,
    agents: pages?.[0]?.agents ?? [],
    titles: Object.fromEntries((pages ?? []).flatMap((page) => Object.entries(page.titles ?? {}))),
  };
}

export type Actions = ReturnType<typeof useActions>;
