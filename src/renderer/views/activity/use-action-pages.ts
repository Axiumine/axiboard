// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions a search asks for, a page at a time: the first page when the search is made, the next ones on "Show more". When
// `round` goes up (the index was read again) what is shown is read again, as far as it goes, and replaced in one step.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ActivityAction, ActivityAgentCount, ActivityPage, ActivitySearch } from '../../../../shared/src/activity-types';
import { NOT_HERE, activityApi, answerError, errorText, isAnswer } from './api';

/** How many actions a page asks for; the engine gives 500 at most. */
export const PAGE = 100;
const PAGE_MAX = 500;

export interface ActionPages {
  actions: ActivityAction[];
  /** The titles of their sessions, by id. */
  titles: Partial<Record<string, string>>;
  more: boolean;
  /** The subagents of what the search is in; while a new search is on its way, those of the one before. */
  agents: ActivityAgentCount[];
  /** The first page of this search is on its way. */
  loading: boolean;
  /** The next page is on its way. */
  loadingMore: boolean;
  error: string | null;
  showMore: () => void;
  retry: () => void;
}

interface State {
  key: string;
  actions: ActivityAction[];
  titles: Partial<Record<string, string>>;
  more: boolean;
  agents: ActivityAgentCount[];
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
}
const START = (key: string, agents: ActivityAgentCount[] = []): State => ({ key, actions: [], titles: {}, more: false, agents, loading: true, loadingMore: false, error: null });

/** A page's answer, or the reason there is none. */
async function ask(projectId: string, search: ActivitySearch): Promise<ActivityPage | string> {
  const api = activityApi();
  if (typeof api?.searchActivity !== 'function') return NOT_HERE;
  try {
    const answer = await api.searchActivity(projectId, search);
    return isAnswer(answer) ? answer : String(answerError(answer));
  } catch (cause) {
    return errorText(cause);
  }
}

export function useActionPages(projectId: string, search: ActivitySearch, round: number): ActionPages {
  const key = JSON.stringify(search);
  const [state, setState] = useState<State>(() => START(key));
  const [tries, setTries] = useState(0);
  const latest = useRef({ state, search, key, round });
  /** A next page is on its way: a second press before it comes asks for nothing (the state is read at the next render). */
  const asking = useRef(false);
  latest.current = { state, search, key, round };

  useEffect(() => {
    let live = true;
    const same = latest.current.state.key === key;
    // A new search starts from nothing; the same one read again keeps what shows until the answer replaces it.
    if (!same) setState((before) => START(key, before.agents));
    const limit = same ? Math.min(PAGE_MAX, Math.max(PAGE, latest.current.state.actions.length)) : PAGE;
    void ask(projectId, { ...latest.current.search, limit }).then((page) => {
      if (!live) return;
      setState((before) => (typeof page === 'string' ? { ...before, key, loading: false, loadingMore: false, error: page } : { key, actions: page.actions, titles: page.titles ?? {}, more: page.more, agents: page.agents ?? [], loading: false, loadingMore: false, error: null }));
    });
    return () => {
      live = false;
    };
  }, [projectId, key, round, tries]);

  const showMore = useCallback(() => {
    const { state: shown, search: asked, key: wanted, round: begun } = latest.current;
    const last = shown.actions.at(-1);
    if (!shown.more || asking.current || !last) return;
    asking.current = true;
    setState((before) => ({ ...before, loadingMore: true, error: null }));
    void ask(projectId, { ...asked, after: last.id, limit: PAGE }).then((page) => {
      asking.current = false;
      // Another search was made while this page came, or the list was read again: this page is of another list.
      if (latest.current.key !== wanted || latest.current.round !== begun) return;
      setState((before) => (typeof page === 'string' ? { ...before, loadingMore: false, error: page } : { ...before, actions: [...before.actions, ...page.actions], titles: { ...before.titles, ...page.titles }, more: page.more, loadingMore: false }));
    });
  }, [projectId]);

  const retry = useCallback(() => {
    setState((before) => ({ ...before, loading: before.actions.length === 0, error: null }));
    setTries((before) => before + 1);
  }, []);
  // For one render after a new search, what is there is the old one's: nothing of it is shown.
  const shown = state.key === key ? state : START(key, state.agents);
  return { actions: shown.actions, titles: shown.titles, more: shown.more, agents: shown.agents, loading: shown.loading, loadingMore: shown.loadingMore, error: shown.error, showMore, retry };
}
