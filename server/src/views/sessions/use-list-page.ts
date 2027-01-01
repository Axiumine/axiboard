// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions list draws from: its choices, the search, the facts of its rows, what is shown or folded, and the
// places its rows keep until a re-sort.
import type { Session } from '@axiboard/shared/remote/dto';
import { projectOf, type PlaceProject } from '@axiboard/shared/session-places';
import { sessionMemory } from '@axiboard/shared/usage-chart';
import { useRef, useState } from 'react';
import type { Link } from '../../link/link';
import { useBranches } from '../../ui/branches';
import { useEvery } from '../../ui/every';
import { useLoaded } from '../../ui/hooks';
import { usePreference } from '../../ui/preferences';
import { useFileConflicts, useHandoffs, useListSettings } from '../../ui/session-marks';
import { listPreference, type ListChoices } from './list-choices';
import { namesOf } from './list-filter';
import { sessionList, type ListFacts, type RowExtras, type SessionList } from './list-model';
import { useList } from './use-list';
import { useHits, useSearchText, type SearchText } from './use-search';

/** How often the memory of the sessions is measured. */
const MEMORY_MS = 10_000;

async function readMemory(link: Link): Promise<ReadonlyMap<string, number>> {
  return link.has('get-process-usage') ? sessionMemory(await link.request('get-process-usage')) : new Map<string, number>();
}

interface Asked {
  readonly projects: readonly PlaceProject[];
  readonly messages: boolean;
  readonly owners: boolean;
}

function useRowExtras(sessions: readonly Session[], { projects, messages, owners }: Asked): RowExtras {
  const conflicts = useFileConflicts();
  const memory = useLoaded('session-memory', readMemory);
  useEvery(MEMORY_MS, memory.reload);
  const handoffs = useHandoffs();
  const roots = new Set(projects.map((project) => project.root));
  const branches = useBranches(sessions.map((session) => session.projectPath).filter((path) => !roots.has(path)));
  return { conflicts, memory: memory.data ?? new Map<string, number>(), branches, continued: new Set(Object.keys(handoffs)), messages, owners };
}

interface Places {
  readonly key: string;
  readonly order: Map<string, string[]>;
  readonly groups: string[];
}

/** The rows stay where they were while the choices and the search are the same, until a re-sort. */
function usePlaces(asked: string) {
  const kept = useRef<Places | null>(null);
  const [turn, setTurn] = useState(0);
  const key = `${turn} ${asked}`;
  return {
    stored: kept.current?.key === key ? { order: kept.current.order, groups: kept.current.groups } : {},
    keep: (places: SessionList['places']) => {
      kept.current = { key, ...places };
    },
    resort: () => setTurn((was) => was + 1),
  };
}

export interface ListPage {
  readonly inProject: boolean;
  readonly choices: ListChoices;
  readonly setChoices: (choices: ListChoices) => void;
  readonly search: SearchText;
  readonly data: ReturnType<typeof useList>;
  /** The sessions of this list, before its choices. */
  readonly sessions: readonly Session[];
  readonly facts: ListFacts;
  readonly list: SessionList;
  readonly open: ReadonlySet<string>;
  /** Shows what a row hides, or hides it again. */
  readonly toggle: (key: string, shown?: boolean) => void;
  readonly fold: (group: string, folded: boolean) => void;
  readonly resort: () => void;
  readonly names: ReturnType<typeof namesOf>;
}

const NOTHING: ReadonlySet<string> = new Set();

/**
 * The groups folded away. A search opens them all, as the desktop's does, so that no match is out of sight; what is
 * folded while it is on is of that search alone.
 */
function useFolds(query: string, choices: ListChoices, setChoices: ListPage['setChoices']): { collapsed: readonly string[]; fold: ListPage['fold'] } {
  const [during, setDuring] = useState<{ query: string; keys: readonly string[] }>({ query: '', keys: [] });
  const ofSearch = during.query === query ? during.keys : [];
  const collapsed = query ? ofSearch : choices.collapsed;
  const fold = (group: string, folded: boolean): void => {
    const others = collapsed.filter((key) => key !== group);
    const keys = folded ? [...others, group] : others;
    if (query) setDuring({ query, keys });
    else setChoices({ ...choices, collapsed: keys });
  };
  return { collapsed, fold };
}

function useOpened(): Pick<ListPage, 'open' | 'toggle'> {
  const [open, setOpen] = useState(NOTHING);
  const toggle = (key: string, shown = !open.has(key)): void => {
    setOpen((was) => new Set(shown ? [...was, key] : [...was].filter((other) => other !== key)));
  };
  return { open, toggle };
}

export function useListPage(projectId: string | undefined): ListPage {
  const inProject = !!projectId;
  const [choices, setChoices] = usePreference(listPreference(inProject));
  const search = useSearchText();
  const data = useList(choices.view.showArchived || search.searching);
  // Filed in the project, or in its folder, as the engine and the tree have them.
  const sessions = inProject ? data.sessions.filter((session) => projectOf(session, data.facts.projects)?.id === projectId) : data.sessions;
  const searchIds = useHits(search.query, choices, { sessions, projects: data.facts.projects });
  const settings = useListSettings();
  const facts: ListFacts = { ...data.facts, extras: useRowExtras(sessions, { projects: data.facts.projects, messages: settings.messages, owners: !inProject }) };
  const { open, toggle } = useOpened();
  const { view, byTrack, agents, places } = choices;
  const { collapsed, fold } = useFolds(search.query, choices, setChoices);
  const kept = usePlaces(JSON.stringify([view, byTrack, agents, places, search.query]));
  const tracks = new Map(data.projects.flatMap((project) => project.tracks.map((track) => [track.id, track.name] as const)));
  const asked = { inProject, searchIds, now: data.now, limits: settings, agents, places, leftOut: search.leftOut, open, collapsed };
  const list = sessionList(sessions, view, facts, { ...asked, ...(byTrack ? { tracks } : {}), ...kept.stored });
  // Nothing read yet, or nothing listed, is no place to keep.
  if (!data.loading && list.total) kept.keep(list.places);
  return { inProject, choices, setChoices, search, data, sessions, facts, list, open, toggle, fold, resort: kept.resort, names: namesOf(sessions, data.facts.projects) };
}
