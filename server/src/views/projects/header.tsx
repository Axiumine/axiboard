// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line over a project's views, as the desktop's project header. A click on a folder opens its files, on the note,
// the tasks or the schedules their view, on its buttons it attaches a folder or starts a session; on "⋯", or a right
// click anywhere on it, the project's actions.
import type { MouseEvent } from '@opentui/core';
import { projectSessions, rollupState } from '@axiboard/shared/project-groups';
import type { Project } from '@axiboard/shared/remote/dto';
import type { ReactNode } from 'react';
import { useNow } from '../attempt';
import { attempt } from '../../ui/attempt';
import type { FrontProps } from '../../ui/contract';
import type { Part } from '../../ui/fit-parts';
import { useShell } from '../../ui/hooks';
import { useCopy } from '../../ui/kit';
import type { LiveSessions } from '../../ui/live-sessions';
import { clicked, RIGHT_BUTTON } from '../../ui/mouse';
import { useRunningTasks } from '../../ui/sidebar-tasks';
import { useTheme } from '../../ui/theme';
import { colorOf } from '../../ui/tone';
import { useWidth } from '../../ui/use-width';
import { openProjectMenu } from '../sessions/project-menu';
import { attachFolder } from '../sessions/project-parts';
import { iconText } from '../sessions/projects-model';
import type { Deps } from '../sessions/session-actions';
import { useFolderGit } from './folder-git';
import { headerParts, statusOf, type HeaderFacts } from './header-model';
import { ProjectPicture, useDrawsPictures } from './picture';

const MENU = ' ⋯ ';
const PICTURE = 2;

interface Read {
  readonly project: Project;
  readonly data: LiveSessions;
}

function useFacts({ project, data }: Read, isPictured: boolean): HeaderFacts {
  const now = useNow();
  const git = useFolderGit(project);
  const tasks = useRunningTasks([project]).get(project.id) ?? 0;
  const state = rollupState(projectSessions(project), { ...data.live }, data.notices);
  return {
    mark: isPictured ? '' : iconText(project),
    name: project.name,
    status: statusOf(project, now, state === 'attention'),
    state,
    folders: project.folders,
    git,
    hasNote: !!project.hasNote,
    tasks,
    schedules: project.schedules.length,
  };
}

/** Where a click on a part leads, by what the part is. */
function openerOf(project: Project, deps: Deps): (part: string) => void {
  const { id, root, folders } = project;
  const { navigation } = deps;
  const at = { projectId: id };
  const places = new Map<string, () => void>([
    ['status', () => navigation.open('projects.settings', at)],
    ['note', () => navigation.open('sessions.note', at)],
    ['tasks', () => navigation.open('tasks.list', { ...at, folder: root })],
    ['schedules', () => navigation.open('schedules.project', at)],
    ['add-folder', () => void attempt(deps.dialogs, () => attachFolder(deps, project))],
    ['new', () => navigation.open('sessions.new', at)],
    ...folders.map(({ path }): [string, () => void] => [`folder:${path}`, () => navigation.open('files.tree', { ...at, folder: path })]),
  ]);
  return (part) => places.get(part)?.();
}

/** The left button presses the part; the right one is the line's, for the menu. */
const onLeft =
  (run: () => void) =>
  (event: MouseEvent): void => {
    if (event.button !== RIGHT_BUTTON) clicked(run)(event);
  };

function Words({ parts, onPress }: Readonly<{ parts: readonly Part[]; onPress: (id: string) => void }>): ReactNode {
  const theme = useTheme();
  return parts.map(({ id, text, tone = 'muted' }, at) => (
    <text key={id} flexShrink={id === 'name' ? 1 : 0} wrapMode="none" fg={colorOf(theme, tone)} onMouseDown={onLeft(() => onPress(id))}>
      {at ? ` · ${text}` : text}
    </text>
  ));
}

function Line({ project, data }: Read): ReactNode {
  const theme = useTheme();
  const { link, dialogs, navigation } = useShell();
  const copy = useCopy();
  const { ref, width, measure } = useWidth();
  const isPictured = useDrawsPictures() && !!project.icon;
  const facts = useFacts({ project, data }, isPictured);
  const deps: Deps = { link, dialogs, navigation, copy, reload: data.reload };
  const onPress = openerOf(project, deps);
  const menu = (): void => void attempt(dialogs, () => openProjectMenu(deps, project, data.live));
  const press = (event: MouseEvent): void => {
    if (event.button === RIGHT_BUTTON) menu();
  };
  const open = (event: MouseEvent): void => {
    // The line under the button would open the menu again.
    event.stopPropagation();
    menu();
  };
  const room = width - MENU.length - 1 - (isPictured ? PICTURE + 1 : 0);
  const parts = headerParts(facts, room);
  return (
    <box ref={ref} onSizeChange={measure} height={1} flexShrink={0} flexDirection="row" backgroundColor={theme.surface} onMouseDown={press}>
      <box width={1} flexShrink={0} />
      {isPictured ? <ProjectPicture project={project} width={PICTURE} height={1} /> : null}
      {isPictured ? <box width={1} flexShrink={0} /> : null}
      <box flexGrow={1} flexShrink={1} flexBasis={0} flexDirection="row" overflow="hidden">
        <Words parts={parts} onPress={onPress} />
      </box>
      <box flexShrink={0} onMouseDown={open}>
        <text fg={theme.muted}>{MENU}</text>
      </box>
    </box>
  );
}

export function ProjectHeader({ target, data }: FrontProps): ReactNode {
  const project = data.projects.find((one) => one.id === target.projectId);
  return project ? <Line key={project.id} project={project} data={data} /> : null;
}
