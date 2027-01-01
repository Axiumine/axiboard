// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Projects list: Enter opens a project's Overview, "." its menu, "n" makes a new one, "f" searches them and their
// sessions.
import type { Project, ProjectPlan } from '@axiboard/shared/remote/dto';
import { useState, type ReactNode } from 'react';
import { useOpenMenu } from '../../ui/command-registry';
import { useRunningTasks } from '../../ui/sidebar-tasks';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, useCopy, type ListRow } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { SearchField } from '../../ui/search-field';
import { useNow } from '../attempt';
import { ProjectPicture, useDrawsPictures } from '../projects/picture';
import { isRunning } from './list-model';
import { listRow } from './list-rows';
import { openProjectMenu } from './project-menu';
import { movedStarred, projectListRow, projectRows, type ProjectFacts, type ProjectRowItem } from './projects-model';
import { useProjectsSearch, type ProjectsSearch, type SearchedRow } from './projects-search';
import { change, openSession, type Deps } from './session-actions';

/** The plan and todos of every project that is not done, for the numbers on its row. */
function usePlans(projects: readonly Project[]): ProjectFacts['plans'] {
  const open = projects.filter((project) => project.status !== 'done').map((project) => project.id);
  const loaded = useLoaded(
    `plans:${open.join()}`,
    async (link) => {
      const plans = await Promise.all(open.map((id) => link.request('get-project-plan', id).catch(() => null)));
      return Object.fromEntries(open.map((id, at): [string, Pick<ProjectPlan, 'plan' | 'todos'> | null] => [id, plans[at] ?? null]));
    },
    ['project-plan-changed'],
  );
  return loaded.data ?? {};
}

/** Asks which of the project's actions, and runs it. */
function useMenu() {
  const { link, dialogs, navigation } = useShell();
  const store = useLiveSessions();
  const copy = useCopy();
  const deps: Deps = { link, dialogs, navigation, reload: store.reload, copy };
  const open = (project: Project): Promise<void> => openProjectMenu(deps, project, store.live);
  return { deps, store, open };
}

/** Shift and an arrow move a starred project among the starred ones. */
function orderKeys(deps: Deps, rows: readonly ProjectRowItem[], id: string): KeyBinding[] {
  return ([-1, 1] as const).flatMap((step): KeyBinding[] => {
    const ids = movedStarred(rows, id, step);
    return ids ? [{ key: step < 0 ? 'shift+up' : 'shift+down', label: 'move', run: () => void change(deps, 'set-starred-order', ids) }] : [];
  });
}

function emptyText(loading: boolean, searching: boolean): string {
  if (loading) return 'Loading…';
  return searching ? 'Nothing found' : 'No projects yet: press n to make one';
}

interface RowActions {
  readonly enter: (row: SearchedRow) => void;
  readonly menu: (row: SearchedRow) => void;
}

function useRowActions({ deps, open }: ReturnType<typeof useMenu>, search: ProjectsSearch): RowActions {
  const openMenu = useOpenMenu();
  return {
    enter: (row) => {
      if (row.kind === 'project') deps.navigation.open('overview.main', { projectId: row.project.id });
      else if (row.kind === 'found') openSession(deps, row.session, (id) => isRunning(search.facts, id));
    },
    menu: (row) => {
      if (row.kind === 'project') void open(row.project);
      else if (row.kind === 'found') openMenu({ sessionId: row.session.sessionId });
    },
  };
}

/** A project's picture stands in place of its mark as text, where the terminal draws pictures. */
function pictured(row: ProjectRowItem, listed: ListRow): ListRow {
  if (row.kind !== 'project' || !row.project.icon) return listed;
  const lead = (
    <box width={3} flexShrink={0}>
      <ProjectPicture project={row.project} width={2} height={1} />
    </box>
  );
  return { ...listed, title: row.project.name, lead };
}

export function ProjectsView({ focused }: ViewProps): ReactNode {
  const project = useMenu();
  const { deps, store } = project;
  const plans = usePlans(store.projects);
  const search = useProjectsSearch(store.projects, deps);
  const actions = useRowActions(project, search);
  const now = useNow();
  const tasks = useRunningTasks(store.projects);
  const pictures = useDrawsPictures();
  const facts: ProjectFacts = { live: store.live, notices: store.notices, plans, tasks, now };
  const projectRow = (row: ProjectRowItem): ListRow => {
    const words = projectListRow(row, facts);
    return pictures ? pictured(row, words) : words;
  };
  const listed = projectRows(store.projects, facts);
  const rows = search.rows ?? listed;
  const [selected, setSelected] = useState<string | null>(null);
  const current = rows.find((row) => row.key === selected);
  const listFocused = focused && !search.search.typing;
  const keys: KeyBinding[] = [{ key: 'n', label: 'new project', run: () => deps.navigation.open('projects.new', {}) }, { key: 'f', label: 'search', run: search.search.open }, ...search.keys(current)];
  if (current && current.kind !== 'group') keys.push({ key: '.', label: 'menu', run: () => actions.menu(current) });
  if (current?.kind === 'project' && !search.rows) keys.push(...orderKeys(deps, listed, current.project.id));
  useKeys(listFocused, keys);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {search.search.typing ? <SearchField query={search.search.text} where={search.where} focused={focused} onType={search.search.type} onKeep={search.search.keep} onEnd={search.search.end} onWhere={search.chooseWhere} /> : null}
      {store.error ? <Message text={`Error: ${store.error}`} tone="danger" /> : null}
      <List
        items={rows}
        keyOf={(row) => row.key}
        row={(row) => (row.kind === 'found' ? listRow({ kind: 'earlier', key: row.key, session: row.session }, search.facts, now) : projectRow(row))}
        focused={listFocused}
        skips={(row) => row.kind === 'group'}
        onSelect={(row) => setSelected(row.key)}
        onOpen={actions.enter}
        filterable
        empty={emptyText(store.loading, !!search.rows)}
      />
    </box>
  );
}
