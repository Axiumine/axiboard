// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search of the lists, as the desktop's search box: it filters while it is written, by title and folder name at once,
// and by what the messages say once the writing pauses.
import { isList } from '@axiboard/shared/is-record';
import type { Session } from '@axiboard/shared/remote/dto';
import { titleMatches } from '@axiboard/shared/session-overview';
import { folderOf, type PlaceProject } from '@axiboard/shared/session-places';
import { useEffect, useRef, useState } from 'react';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { Link } from '../../link/link';
import { escapeIsHeld, useShell } from '../../ui/hooks';
import { foundBy, type Where } from '../session-overview/search';

/** How long the writing pauses before the messages are searched, as the desktop's box waits. */
export const SEARCH_DEBOUNCE_MS = 200;

export interface SearchText {
  /** What is written, as it is. */
  readonly text: string;
  /** What is searched: it, without the spaces around. */
  readonly query: string;
  /** The field is open. */
  readonly typing: boolean;
  /** What was left out of this search: sessions and projects, by id. */
  readonly leftOut: ReadonlySet<string>;
  /** A search is on, or being written. */
  readonly searching: boolean;
  readonly type: (query: string) => void;
  readonly open: () => void;
  /** Closes the field; the search stays. */
  readonly keep: () => void;
  readonly end: () => void;
  readonly leaveOut: (ids: readonly string[]) => void;
  readonly restore: () => void;
}

const NONE: ReadonlySet<string> = new Set();

export function useSearchText(): SearchText {
  const [query, setQuery] = useState('');
  const [typing, setTyping] = useState(false);
  const [leftOut, setLeftOut] = useState(NONE);
  // A new query starts with nothing left out.
  const type = (next: string): void => {
    setQuery(next);
    setLeftOut(NONE);
  };
  return {
    text: query,
    query: query.trim(),
    typing,
    leftOut,
    searching: typing || query.trim() !== '',
    type,
    open: () => setTyping(true),
    keep: () => setTyping(false),
    end: () => {
      type('');
      setTyping(false);
    },
    leaveOut: (ids) => setLeftOut((was) => new Set([...was, ...ids])),
    restore: () => setLeftOut(NONE),
  };
}

/** Escape ends the search, but not while the list's own filter has it: that is cleared first. */
export const endUnlessHeld = (end: () => void) => (): void => {
  if (!escapeIsHeld()) end();
};

interface Searched {
  readonly sessions: readonly Session[];
  readonly projects: readonly PlaceProject[];
}

/** The sessions the search index, or the messages asked for, say the query finds. */
async function hitsOf(link: Link, query: string, { where, messages }: Where, searched: Searched): Promise<Iterable<string, unknown, unknown>> {
  if (where === 'first' || where === 'last') return foundBy(link, query, { ...searched, where, messages });
  const found: unknown = await link.request('search', 'session', query, where === 'titles').catch(() => []);
  return isList(found)
    ? found.flatMap((hit) => {
        const { id } = fieldsOf(hit);
        return typeof id === 'string' ? [id] : [];
      })
    : [];
}

const named = (query: string, { sessions, projects }: Searched): string[] => {
  const lower = query.toLowerCase();
  return sessions.filter((session) => titleMatches(session, query) || folderOf(session, projects).label.toLowerCase().includes(lower)).map((session) => session.sessionId);
};

/** The sessions the query finds; null with no query. */
export function useHits(query: string, { where, messages }: Where, searched: Searched): ReadonlySet<string> | null {
  const { link } = useShell();
  const [hits, setHits] = useState<{ readonly query: string; readonly ids: Iterable<string, unknown, unknown> }>({ query: '', ids: [] });
  const latest = useRef(searched);
  latest.current = searched;
  useEffect(() => {
    if (!query) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      void hitsOf(link, query, { where, messages }, latest.current).then((ids) => {
        if (live) setHits({ query, ids });
      });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [link, query, where, messages]);
  if (!query) return null;
  return new Set([...named(query, searched), ...(hits.query === query ? hits.ids : [])]);
}
