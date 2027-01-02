// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search of the Projects list, as the desktop's: each project it finds, with its sessions that match under it; what
// is left out of the search, and "Stop N running".
import type { Project, Session } from '@axiboard/shared/remote/dto';
import { sessionTitle } from '@axiboard/shared/session-rows';
import { projectOf } from '@axiboard/shared/session-places';
import { matcherOf } from '@axiboard/shared/list-search';
import { projectSearchResults, runningAmong } from '@axiboard/shared/session-search';
import type { KeyBinding } from '../../ui/contract';
import { usePreference } from '../../ui/preferences';
import { WHERE_NAMES } from '../session-overview/prefs';
import { askWhere } from '../session-overview/search';
import { listPreference } from './list-choices';
import { isRunning, type ListFacts } from './list-model';
import type { ProjectRowItem } from './projects-model';
import { stopFound, type Deps } from './session-actions';
import { useList } from './use-list';
import { endUnlessHeld, useHits, useSearchText, type SearchText } from './use-search';

export type SearchedRow = ProjectRowItem | { readonly kind: 'found'; readonly key: string; readonly session: Session };

export interface ProjectsSearch {
  readonly search: SearchText;
  readonly facts: ListFacts;
  readonly where: string;
  /** The rows of what was found; null without a search. */
  readonly rows: readonly SearchedRow[] | null;
  readonly chooseWhere: () => void;
  readonly keys: (row: SearchedRow | undefined) => KeyBinding[];
}

const idOf = (row: SearchedRow | undefined): string[] => {
  if (row?.kind === 'found') return [row.session.sessionId];
  return row?.kind === 'project' ? [row.project.id] : [];
};

export function useProjectsSearch(projects: readonly Project[], deps: Deps): ProjectsSearch {
  const search = useSearchText();
  const data = useList(search.searching);
  const [choices, setChoices] = usePreference(listPreference(false));
  const matchIds = useHits(search.query, choices, { sessions: data.sessions, projects: data.facts.projects });
  const running = (id: string): boolean => isRunning(data.facts, id);
  const sessionsOf = (project: Project): Session[] => data.sessions.filter((session) => projectOf(session, data.facts.projects)?.id === project.id);
  const results = matchIds ? projectSearchResults(projects, { matches: matcherOf(search.query), matchIds, excludedProjects: search.leftOut, excludedSessions: search.leftOut, sessionsOf, isRunning: running }) : null;
  const rows = results?.flatMap(({ project, sessions }): SearchedRow[] => [{ kind: 'project', key: project.id, project }, ...sessions.map((session): SearchedRow => ({ kind: 'found', key: `${project.id}:${session.sessionId}`, session }))]) ?? null;
  const shown = runningAmong(results?.flatMap((result) => result.sessions) ?? [], running);
  const stop = (): void => {
    const sessions = shown.map((session) => ({ sessionId: session.sessionId, title: sessionTitle(session), busy: !!data.facts.live[session.sessionId]?.busy }));
    void stopFound(deps, sessions, search.query);
  };
  const keys = (row: SearchedRow | undefined): KeyBinding[] => {
    if (!search.query) return [];
    const ids = idOf(row);
    return [
      { key: 'escape', label: 'end search', run: endUnlessHeld(search.end) },
      ...(ids.length ? [{ key: 'x', label: 'leave out', run: () => search.leaveOut(ids) }] : []),
      ...(search.leftOut.size ? [{ key: 'r', label: `restore ${search.leftOut.size}`, run: search.restore }] : []),
      ...(shown.length ? [{ key: 'shift+x', label: `stop ${shown.length} running`, run: stop }] : []),
    ];
  };
  const chooseWhere = async (): Promise<void> => {
    const asked = await askWhere(deps.dialogs, choices);
    if (asked) setChoices({ ...choices, ...asked });
  };
  return { search, facts: data.facts, where: WHERE_NAMES[choices.where], rows, chooseWhere: () => void chooseWhere(), keys };
}
