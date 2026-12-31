// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Projects and sessions in one list: by project, as the Projects tab always was, or all the sessions together. A project
// without sessions is at the foot of either, and one choice hides them all.

type ListView = 'projects' | 'sessions';

interface ListChoice {
  view: ListView;
  /** Whether the projects without sessions are listed. */
  showsEmpty: boolean;
}

const LIST_VIEWS: readonly [ListView, string][] = [
  ['projects', 'By project'],
  ['sessions', 'All sessions'],
];

const EMPTY_LABEL = 'Projects without sessions';
const EMPTY_HEADING = 'No sessions yet';

/** What was saved, or the list as it is at first: by project, with every project in it. */
function listChoice(saved: unknown): ListChoice {
  const { view, showsEmpty } = (typeof saved === 'object' && saved !== null ? saved : {}) as Partial<Record<keyof ListChoice, unknown>>;
  return { view: view === 'sessions' ? 'sessions' : 'projects', showsEmpty: showsEmpty !== false };
}

/** The projects with a session, then those without one, unless they are hidden. Each part keeps its order. */
function emptyLast<P>(projects: readonly P[], hasSessions: (project: P) => boolean, showsEmpty: boolean): P[] {
  const full = projects.filter((project) => hasSessions(project));
  return showsEmpty ? [...full, ...projects.filter((project) => !hasSessions(project))] : full;
}

export { LIST_VIEWS, EMPTY_LABEL, EMPTY_HEADING, listChoice, emptyLast };
export type { ListView, ListChoice };
