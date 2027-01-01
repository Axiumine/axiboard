// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search of the Session Overview, as the desktop's: by title and folder name always, and by what the messages say
// when asked, from 3 characters.
import { isList } from '@axiboard/shared/is-record';
import type { Session } from '@axiboard/shared/remote/dto';
import { OVERVIEW_LIMITS, titleMatches } from '@axiboard/shared/session-overview';
import { folderOf, type PlaceProject } from '@axiboard/shared/session-places';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import type { PageSearch } from './memory';
import { clamped, SEARCH_WHERE, type PagePrefs, type SearchWhere } from './prefs';

const LEAST_QUERY = 3;
/** The most session ids the computer takes in one search of the messages. */
const MOST_IDS = 5000;

export interface SearchedIn {
  readonly sessions: readonly Session[];
  readonly projects: readonly PlaceProject[];
  readonly where: SearchWhere;
  readonly messages: number;
}

/** What the messages say the query finds; none when they are not searched, or cannot be. */
async function messageHits(link: Link, query: string, { sessions, where, messages }: SearchedIn): Promise<readonly unknown[]> {
  if (where === 'titles' || query.length < LEAST_QUERY) return [];
  const ids = sessions.map((session) => session.sessionId).slice(0, MOST_IDS);
  const asked: Promise<unknown> = link.has('search-sessions') ? link.request('search-sessions', query, { which: where, n: messages }) : link.request('search-session-ids', query, ids);
  const found: unknown = await asked.catch(() => []);
  return isList(found) ? found : [];
}

/** The sessions a query finds. */
export async function foundBy(link: Link, query: string, searched: SearchedIn): Promise<Set<string>> {
  const lower = query.toLowerCase();
  const named = searched.sessions.filter((session) => titleMatches(session, query) || folderOf(session, searched.projects).label.toLowerCase().includes(lower));
  const ids = new Set(named.map((session) => session.sessionId));
  for (const id of await messageHits(link, query, searched)) if (typeof id === 'string') ids.add(id);
  return ids;
}

/** What the search asks, and the choices of it to keep; null to end the search. */
export interface Asked {
  readonly query: string;
  readonly where: SearchWhere;
  readonly messages: number;
}

/** Where to search, and how many messages for the first or the last ones; undefined when the user leaves it. */
async function askWhere(dialogs: Dialogs, prefs: PagePrefs): Promise<Pick<Asked, 'where' | 'messages'> | undefined> {
  const chosen = await dialogs.pick({ title: 'Search in', choices: SEARCH_WHERE.map(([id, title]) => ({ id, title })), initial: prefs.where });
  const where = SEARCH_WHERE.find(([id]) => id === chosen)?.[0];
  if (!where) return undefined;
  if (where === 'titles' || where === 'all') return { where, messages: prefs.messages };
  const many = await dialogs.prompt({ title: `How many of the ${where} messages`, initial: String(prefs.messages) });
  return many === null ? undefined : { where, messages: clamped(Number.parseInt(many, 10), OVERVIEW_LIMITS.n, prefs.messages) };
}

/** Asks what to search and where; undefined when the user leaves it as it is. */
export async function askSearch(dialogs: Dialogs, prefs: PagePrefs, now: PageSearch | null): Promise<Asked | null | undefined> {
  const written = await dialogs.prompt({ title: 'Search sessions', label: 'Empty to end the search', initial: now?.query ?? '' });
  if (written === null) return undefined;
  const query = written.trim();
  if (!query) return null;
  const searched = await askWhere(dialogs, prefs);
  return searched && { query, ...searched };
}
