// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What runs the tools of confirm-tools.ts.

import { createAddProjectFolder, type AddFolderDeps } from './add-project-folder';
import { createAskUser, type AskUserDeps } from './ask-user';
import type { NewChange } from './change-log';
import { createDetachProjectFolder, type DetachFolderDeps } from './detach-project-folder';
import type { ManageSources } from './manage-types';
import { createReadTasks } from './read-tasks';
import { createRunTask, type RunTaskDeps } from './run-task';
import { createTaskFolders, type TaskFoldersDeps } from './task-folders';
import { createUpdateSchedules, type UpdateSchedulesDeps } from './update-schedules';

export interface ConfirmControlDeps extends Omit<AskUserDeps, 'app' | 'db' | 'settingsFor'>,
  Omit<UpdateSchedulesDeps, 'app' | 'askUser' | 'record' | 'db' | 'projects' | 'reads' | 'settingsFor'> {
  settingsFor: UpdateSchedulesDeps['settingsFor'];
  app: ManageSources;
  db: AskUserDeps['db'] & UpdateSchedulesDeps['db'] & { getMeta(id: string): { name?: string | null } | null | undefined };
  projects: AddFolderDeps['projects'] & DetachFolderDeps['projects'] & TaskFoldersDeps['projects'] & UpdateSchedulesDeps['projects'];
  reads: TaskFoldersDeps['reads'] & UpdateSchedulesDeps['reads'];
}

export function createConfirmControl(deps: ConfirmControlDeps) {
  const askUser = createAskUser(deps);
  const record: RunTaskDeps['record'] = (callerId: string, change: Omit<NewChange, 'sessionId' | 'projectId'>) => deps.app.changes()
    .record({ sessionId: callerId, projectId: deps.reads.projectOfSession(callerId)?.id ?? null, ...change });
  const taskFolders = createTaskFolders(deps);
  return {
    add_project_folder: createAddProjectFolder({ ...deps, askUser, record }),
    detach_project_folder: createDetachProjectFolder({ ...deps, askUser, record }),
    read_tasks: createReadTasks({ ...deps, taskFolders }),
    run_task: createRunTask({ ...deps, taskFolders, askUser, record }),
    update_schedules: createUpdateSchedules({ ...deps, askUser, record }),
  };
}
