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

/** The sessions whose title, or folder, holds the words. */
export function namedBy(query: string, { sessions, projects }: Pick<SearchedIn, 'sessions' | 'projects'>): Session[] {
  const lower = query.toLowerCase();
  return sessions.filter((session) => titleMatches(session, query) || folderOf(session, projects).label.toLowerCase().includes(lower));
}

/** The sessions a query finds. */
export async function foundBy(link: Link, query: string, searched: SearchedIn): Promise<Set<string>> {
  const ids = new Set(namedBy(query, searched).map((session) => session.sessionId));
  for (const id of await messageHits(link, query, searched)) if (typeof id === 'string') ids.add(id);
  return ids;
}

/** Where the search looks, and how many of the first, or last, messages. */
export type Where = Pick<PagePrefs, 'where' | 'messages'>;

/** Where to search, and how many messages for the first or the last ones; undefined when the user leaves it. */
export async function askWhere(dialogs: Dialogs, prefs: Where): Promise<Where | undefined> {
  const chosen = await dialogs.pick({ title: 'Search in', choices: SEARCH_WHERE.map(([id, title]) => ({ id, title })), initial: prefs.where });
  const where = SEARCH_WHERE.find(([id]) => id === chosen)?.[0];
  if (!where) return undefined;
  if (where === 'titles' || where === 'all') return { where, messages: prefs.messages };
  const many = await dialogs.prompt({ title: `How many of the ${where} messages`, label: 'A number, such as 5', verb: 'set', initial: String(prefs.messages) });
  return many === null ? undefined : { where, messages: clamped(Number.parseInt(many, 10), OVERVIEW_LIMITS.n, prefs.messages) };
}
