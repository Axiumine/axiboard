// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the keys of the sessions and tasks do.
import type { Project, Session } from '@axiboard/shared/remote/dto';
import { useShell } from '../../ui/hooks';
import { launch } from './deps';
import type { Mark } from './marks';
import { forceStopOwner, killProcess, stopOwner } from './owner-actions';
import { projectIdOf } from './reads';
import type { TaskActions } from './task-keys';

export interface TaskContext {
  readonly sessions: ReadonlyMap<string, Session>;
  readonly projects: readonly Project[];
  readonly mark: Mark;
  /** Reads the list again. */
  readonly reload: () => void;
}

export function useTaskActions({ sessions, projects, mark, reload }: TaskContext): TaskActions {
  const { link, dialogs, navigation } = useShell();
  const deps = { link, dialogs };
  const then = (work: Promise<boolean>): void =>
    launch(
      dialogs,
      work.then((asked) => {
        if (asked) reload();
      }),
    );
  return {
    stop: ({ owner, title }) => then(stopOwner(deps, { owner, title }, mark)),
    force: ({ owner, title }) => then(forceStopOwner(deps, { owner, title })),
    kill: ({ owner, proc, step }) => then(killProcess(deps, { owner, proc, force: step === 'force' }, mark)),
    openSession: ({ owner }) => {
      const projectId = sessions.get(owner.id)?.projectId;
      navigation.open('terminal.live', { sessionId: owner.id, ...(projectId ? { projectId } : {}), ...(owner.projectPath ? { folder: owner.projectPath } : {}) });
    },
    openLog: ({ projectPath, label }) => {
      const projectId = projectIdOf(projects, projectPath);
      if (!projectId) {
        dialogs.notice('No project has the folder of this task.', 'error');
        return;
      }
      navigation.open('tasks.log', { projectId, folder: String(projectPath), focusOn: { label: String(label) } });
    },
    refresh: reload,
  };
}
