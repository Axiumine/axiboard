// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What session-view-model.ts reads of the sessions and makes of them: its choices, contexts, cards and groups.
import type { SessionPullRequest } from './session-next-step';

type StatusFilter = 'all' | 'running' | 'attention' | 'stopped';
type PinFilter = 'all' | 'pinned' | 'unpinned';
type Period = 'any' | 'today' | 'yesterday' | '3d' | '7d' | '30d';
type Cli = 'claude' | 'codex' | 'opencode' | 'terminal';
type SortBy = 'activity' | 'priority' | 'created' | 'name' | 'status' | 'place';
type SortDir = 'desc' | 'asc';
type GroupBy = 'none' | 'folder' | 'project' | 'cli' | 'kind' | 'status' | 'period' | 'pinned' | 'launcher' | 'next' | 'agent';
/** `awaiting`: its turn is over and it waits for something else than the user (session-awaiting-text.ts). */
type LiveStateKey = 'attention' | 'working' | 'awaiting' | 'ready' | 'idle' | 'stopped';
type Place = { kind: 'folder'; path: string } | { kind: 'project'; id: string };

type SessionFilters = {
  status: StatusFilter;
  pinned: PinFilter;
  /** The CLIs to show; empty for all. */
  clis: Cli[];
  period: Period;
  place: Place | null;
  /** The id of the one agent profile whose sessions show; left out for all. */
  agent?: string;
};

type SessionView = {
  includeClosed: boolean;
  showArchived: boolean;
  filters: SessionFilters;
  sort: { by: SortBy; dir: SortDir };
  group: { by: GroupBy };
};

/** What the model reads of a session. */
type ViewSession = {
  sessionId: string;
  starred?: number | boolean;
  archived?: number | boolean;
  name?: string | null;
  aiTitle?: string | null;
  summary?: string | null;
  created?: string | null;
  modified?: string | null;
  runtime?: string | null;
  type?: string;
  /** The agent profile it is of, when it has one, and its name. */
  agentId?: string | null;
  agentName?: string | null;
};

type StatusContext = { isRunning(id: string): boolean; needsInput(id: string): boolean };

type FilterContext<S> = StatusContext & {
  /** The time of the session's last event, in ms. */
  timeOf(session: S): number;
  now: number;
  folderOf(session: S): { key: string; label: string };
  projectOf(session: S): { id: string; name: string } | null;
};

type DoingContext = StatusContext & { isBusy(id: string): boolean; isResponseReady(id: string): boolean; /** Left out where it is not known. */ isAwaiting?(id: string): boolean };

type CardContext<S> = FilterContext<S> & DoingContext & { inProject?: boolean };

type GroupContext<S> = {
  folderOf(session: S): { key: string; label: string };
  projectOf(session: S): { id: string; name: string } | null;
  launchGroupOf(session: S): { key: string; label: string; last?: boolean };
  /** For "Next step"; left out where they are not known. */
  pullRequestsOf?(id: string): readonly SessionPullRequest[];
  now: number;
};

type ListContext<S> = CardContext<S> &
  GroupContext<S> & {
    /** Whether the session has a live terminal (running or just exited). */
    isOpen(id: string): boolean;
    /** The search's results; null or left out without a search. */
    searchIds?: Set<string> | null;
  };

type SessionCard<S> = {
  id: string;
  session: S;
  state: LiveStateKey;
  sortTime: number;
  pinned: boolean;
  running: boolean;
  placeLabel: string;
};

type SessionGroup<C> = {
  key: string;
  label: string;
  kind: 'folder' | 'project' | 'other' | 'none';
  path?: string;
  projectId?: string;
  last?: boolean;
  cards: C[];
};

type Choices<V> = [V, string][];

export type { StatusFilter, PinFilter, Period, Cli, SortBy, SortDir, GroupBy, LiveStateKey, Place, SessionFilters, SessionView, ViewSession, StatusContext, FilterContext, DoingContext, CardContext, GroupContext, ListContext, SessionCard, SessionGroup, Choices };
