// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the user is in this window, for what depends on it: New and the + menu
// (app/shortcuts), and the folder the Save dialog of a new untitled file starts
// in. The session in front, a project's page and its tab, the list of projects
// with none open, or null: Settings, the Task Manager, Stats, a plan or a file.
import { app, el, openSessions, projectWindow, sessionMap, sessionWindow } from '../shell/state';
import { projectHelpers } from '../../views/projects/helpers-island';
import type { PProject, PSession } from '../../views/projects/types';

export type Place =
  | { kind: 'session'; session: PSession }
  | { kind: 'project'; project: PProject; tab: string }
  | { kind: 'projects' };

const shown = (id: 'settingsViewer' | 'processViewer' | 'terminalArea'): boolean => el(id).style.display !== 'none';

/** The terminal of the session in front is on screen: Plans and Files leave it there until something of theirs opens. */
function terminalShown(): boolean {
  const terminal = openSessions.get(app.activeSessionId ?? '')?.element;
  return !!terminal?.classList.contains('visible') && shown('terminalArea');
}

function sessionPlace(): Place | null {
  const id = app.activeSessionId;
  if (!id) return null;
  const session = sessionMap().get(id) ?? openSessions.get(id)?.session;
  return session ? { kind: 'session', session } : null;
}

function projectPlace(): Place | null {
  const project = projectHelpers().selectedProject();
  if (!project) return null;
  const tab = projectHelpers().projectTab(project);
  return (tab === 'session' ? sessionPlace() : null) ?? { kind: 'project', project, tab };
}

function mainWindowPlace(): Place | null {
  if (shown('settingsViewer') || shown('processViewer')) return null;
  if (app.activeTab === 'sessions') return sessionPlace();
  if (app.activeTab === 'projects') return projectPlace() ?? { kind: 'projects' };
  return terminalShown() ? sessionPlace() : null;
}

export function currentPlace(): Place | null {
  if (sessionWindow()) return sessionPlace();
  return projectWindow() ? projectPlace() : mainWindowPlace();
}

/** The folder of the place: the session's, the project's own, or none. */
export function currentFolder(): string | null {
  const place = currentPlace();
  if (place?.kind === 'session') return place.session.projectPath ?? null;
  return place?.kind === 'project' ? place.project.root : null;
}

/** The sidebar's tabs by the names they have on screen, where the two differ. */
const VIEWS: Record<string, string> = { memory: 'files' };

function viewWithoutPlace(): string {
  if (shown('settingsViewer')) return 'settings';
  return shown('processViewer') ? 'task-manager' : VIEWS[app.activeTab] ?? app.activeTab;
}

/** What the window has in front, for the sessions that ask (read_axiboard). */
export function placeInFront(): { view: string; sessionId?: string; projectId?: string; tab?: string } {
  const place = currentPlace();
  if (place?.kind === 'session') return { view: 'session', sessionId: place.session.sessionId };
  if (place?.kind === 'project') return { view: 'project', projectId: place.project.id, tab: place.tab };
  return { view: place ? 'projects' : viewWithoutPlace() };
}
