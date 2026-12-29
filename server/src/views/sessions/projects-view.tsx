// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Projects list: Enter opens a project's sessions, "." its menu, "n" makes a new one.
import type { Project, ProjectPlan } from '@axiboard/shared/remote/dto';
import { useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { useNow } from '../attempt';
import { newProject } from './new-project';
import { projectMenuOf } from './project-menu';
import { movedStarred, projectListRow, projectRows, type ProjectFacts, type ProjectRowItem } from './projects-model';
import { change, type Deps } from './session-actions';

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
  const deps: Deps = { link, dialogs, navigation, reload: store.reload };
  const open = async (project: Project): Promise<void> => {
    const vcs = link.has('get-project-vcs') ? await link.request('get-project-vcs', project.id).catch(() => null) : null;
    const items = projectMenuOf(deps, project, { live: store.live, git: !!vcs?.git, now: Date.now() });
    const picked = await dialogs.pick({ title: project.name, choices: items.map(({ id, title }) => ({ id, title })) });
    await items.find(({ id }) => id === picked)?.run();
  };
  return { deps, store, open };
}

/** Shift and an arrow move a starred project among the starred ones. */
function orderKeys(deps: Deps, rows: readonly ProjectRowItem[], id: string): KeyBinding[] {
  return ([-1, 1] as const).flatMap((step): KeyBinding[] => {
    const ids = movedStarred(rows, id, step);
    return ids ? [{ key: step < 0 ? 'shift+up' : 'shift+down', label: 'move', run: () => void change(deps, 'set-starred-order', ids) }] : [];
  });
}

function emptyText(loading: boolean): string {
  return loading ? 'Loading…' : 'No projects yet: press n to make one';
}

export function ProjectsView({ focused }: ViewProps): ReactNode {
  const { deps, store, open } = useMenu();
  const plans = usePlans(store.projects);
  const now = useNow();
  const facts: ProjectFacts = { live: store.live, notices: store.notices, plans, now };
  const rows = projectRows(store.projects, facts);
  const [selected, setSelected] = useState<ProjectRowItem | null>(null);
  const current = rows.find((row) => row.key === selected?.key);
  const keys: KeyBinding[] = [{ key: 'n', label: 'new project', run: () => void newProject(deps) }];
  if (current?.kind === 'project') keys.push({ key: '.', label: 'menu', run: () => void open(current.project) }, ...orderKeys(deps, rows, current.project.id));
  useKeys(focused, keys);
  const enter = (row: ProjectRowItem): void => {
    if (row.kind === 'project') deps.navigation.open('sessions.project', { projectId: row.project.id });
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {store.error ? <Message text={`Error: ${store.error}`} tone="danger" /> : null}
      <List items={rows} keyOf={(row) => row.key} row={(row) => projectListRow(row, facts)} focused={focused} onSelect={setSelected} onOpen={enter} filterable empty={emptyText(store.loading)} />
    </box>
  );
}
