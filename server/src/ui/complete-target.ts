// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A view may be opened with less than the contract promises ('a session view has its session, a view works in a
// folder'): one view names a project alone, another a session alone. The shell knows the rest.
import { projectOf } from '@axiboard/shared/session-places';
import type { ViewTarget } from './contract';
import type { LiveSessions } from './live-sessions';
import { sessionsOf } from './sidebar-model';

type Known = Pick<LiveSessions, 'projects' | 'folders'>;

/** Of a session: its project and its folder, where the target did not say. */
function ofSession(target: ViewTarget, data: Known): ViewTarget {
  const session = sessionsOf(data).find((one) => one.sessionId === target.sessionId);
  if (!session) return target;
  const projectId = target.projectId ?? projectOf(session, data.projects)?.id;
  return { ...target, ...(projectId ? { projectId } : {}), folder: target.folder ?? session.projectPath };
}

/** Of a project alone: its folder. */
function ofProject(target: ViewTarget, data: Known): ViewTarget {
  const root = data.projects.find((project) => project.id === target.projectId)?.root;
  return root && !target.folder ? { ...target, folder: root } : target;
}

/** Where the user is, as a form that starts something takes it: the project, else the folder of a session in none. */
export function startTarget({ projectId, folder }: ViewTarget): ViewTarget {
  if (projectId) return { projectId };
  return folder ? { folder } : {};
}

/** The target with its session's project and folder, or its project's folder, where it did not say. */
export const completeTarget = (target: ViewTarget, data: Known): ViewTarget => (target.sessionId ? ofSession(target, data) : ofProject(target, data));
