// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions list is made from: the shared live store, the archived sessions when they may show, what was set
// aside, the pull requests, the changes to review, and the search of the messages.
import { launchIndex } from '@axiboard/shared/session-launches';
import type { Session } from '@axiboard/shared/remote/dto';
import { diffsFrom } from '@axiboard/shared/ide-diffs';
import { useMemo, useState } from 'react';
import { isList } from '../../../../src/common/unknown-values';
import type { Dialogs } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import type { Link } from '../../link/link';
import { useLiveSessions } from '../../ui/live-sessions';
import { attempt, useNow } from '../attempt';
import type { ListFacts } from './list-model';

/** The most session ids the computer takes in one search of the messages. */
const MAX_IDS = 5000;

const once = (sessions: readonly Session[]): Session[] => [...new Map(sessions.map((session) => [session.sessionId, session])).values()];

/** Every session, the archived ones too when `archived`: they are asked for, or searched. */
function useSessions(archived: boolean) {
  const store = useLiveSessions();
  const all = useLoaded(`all-sessions:${archived}`, (link) => (archived ? link.request('get-projects', true) : Promise.resolve(null)), ['projects-changed']);
  const folders = all.data ?? store.folders;
  const sessions = useMemo(() => once(folders.flatMap((folder) => folder.sessions)), [folders]);
  return { store, folders, sessions };
}

/** What has been set aside, and the pull requests of the sessions; empty while unknown. */
function useExtras() {
  const later = useLoaded('sessions-later', (link) => (link.has('get-sessions-later') ? link.request('get-sessions-later') : Promise.resolve(null)), ['sessions-later-changed']);
  const pulls = useLoaded('session-pulls', (link) => (link.has('get-session-pull-requests') ? link.request('get-session-pull-requests') : Promise.resolve(null)), ['session-pull-requests-changed']);
  const diffs = useLoaded('diffs', async (link) => (link.has('list-pending-diffs') ? Object.values(diffsFrom(await link.request('list-pending-diffs'))) : []), ['mcp-open-diff', 'mcp-diff-resolved', 'mcp-close-tab', 'mcp-close-all-diffs']);
  return {
    later: later.data?.isOn ? later.data.bySession : {},
    pullRequests: pulls.data?.bySession ?? {},
    reviewing: new Set((diffs.data ?? []).map((diff) => diff.sessionId)),
    reload: () => {
      later.reload();
      pulls.reload();
    },
  };
}

export interface MessageSearch {
  readonly query: string;
  readonly ids: ReadonlySet<string>;
}

/** How many of the first, or last, messages of each session are searched. */
const MESSAGES = 5;

const WHERE = [
  { id: 'all', title: 'All messages' },
  { id: 'first', title: `The first ${MESSAGES} messages of each session` },
  { id: 'last', title: `The last ${MESSAGES} messages of each session` },
];

/** The sessions that have the query in their messages; null when the user leaves. */
async function searched(link: Link, dialogs: Dialogs, query: string, ids: readonly string[]): Promise<readonly string[] | null> {
  if (!link.has('search-sessions')) return link.request('search-session-ids', query, ids.slice(0, MAX_IDS));
  const where = await dialogs.pick({ title: 'Search in', choices: WHERE });
  if (where !== 'all' && where !== 'first' && where !== 'last') return null;
  const found = await link.request('search-sessions', query, { which: where, n: MESSAGES });
  return isList(found) ? found.filter((id): id is string => typeof id === 'string') : [];
}

/** The search of the messages: what was asked, and the sessions that have it. */
function useSearch() {
  const { link, dialogs } = useShell();
  const [search, setSearch] = useState<MessageSearch | null>(null);
  const ask = async (): Promise<void> => {
    const query = (await dialogs.prompt({ title: 'Search the messages', initial: search?.query ?? '' }))?.trim();
    if (query === undefined) return;
    if (!query) {
      setSearch(null);
      return;
    }
    await attempt(dialogs, async () => {
      // Every session, the archived ones too, asked for now: the list on the screen may not hold them yet.
      const all = once((await link.request('get-projects', true)).flatMap((folder) => folder.sessions));
      const ids = await searched(
        link,
        dialogs,
        query,
        all.map((session) => session.sessionId),
      );
      if (ids) setSearch({ query, ids: new Set(ids) });
    });
  };
  return { search, ask, clear: () => setSearch(null) };
}

export function useList(showArchived: boolean) {
  const [searching, setSearching] = useState(false);
  const { store, folders, sessions } = useSessions(showArchived || searching);
  const extras = useExtras();
  const search = useSearch();
  const now = useNow();
  const facts: ListFacts = {
    projects: store.projects.map(({ id, name, root }) => ({ id, name, root })),
    live: store.live,
    notices: store.notices,
    launches: useMemo(() => launchIndex(folders), [folders]),
    later: extras.later,
    pullRequests: extras.pullRequests,
    reviewing: extras.reviewing,
  };
  const reload = (): void => {
    store.reload();
    extras.reload();
  };
  const askSearch = async (): Promise<void> => {
    setSearching(true);
    await search.ask();
  };
  const clearSearch = (): void => {
    setSearching(false);
    search.clear();
  };
  return { facts, sessions, now, reload, loading: store.loading, error: store.error, search: search.search, askSearch, clearSearch };
}
