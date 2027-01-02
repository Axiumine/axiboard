// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A command of the app that the engine asks for, when somebody told the voice to go somewhere or to show something
// (src/main/app/app-commands.ts, which says what may be asked), as the desktop's page does them
// (renderer/app/shortcuts/asked-commands.ts): what the commands offered now or the project's tabs have, and nothing
// else. It is begun only when it can be done at once, asking nothing: after a false, nothing happens.
import { filesRoots } from '@axiboard/shared/files-tree';
import { isList } from '@axiboard/shared/is-record';
import { liveFromStates } from '@axiboard/shared/session-rows';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import type { ProjectVcs } from '@axiboard/shared/remote/dto-git';
import type { AppCommand, AskedAppCommand, ProjectTab } from '../../../../src/common/shortcuts/app-commands';
import type { Link } from '../../link/link';
import type { Navigation, ViewTarget } from '../../ui/contract';
import type { LiveSessions } from '../../ui/live-sessions';
import type { Command } from '../../ui/palette-model';
import { isOpen, sessionsOf } from '../../ui/sidebar-model';
import { readProject } from '../files/project';
import { chooseVcs } from '../git/vcs';

/** Where the interface is, and what can be done there, at the moment it is asked. */
export interface Here {
  readonly link: Link;
  readonly data: LiveSessions;
  readonly target: ViewTarget;
  /** What is offered now, by the shell, the views and the places. */
  readonly commands: readonly Command[];
  readonly open: Navigation['open'];
  /** A dialog or a box has the keyboard, or something on screen is not saved. */
  readonly isBusy: boolean;
  /** The prompt of a session's CLI can be read on screen now. */
  readonly canRead: (sessionId: string) => boolean;
}

type Doing = () => unknown;
type Look = () => Here;

/** Each tab of a project's page, its view here and what that view needs. */
export const TABS: Readonly<Record<ProjectTab, { readonly viewId: string; readonly needs: RemoteMethod }>> = {
  overview: { viewId: 'overview.main', needs: 'read-overview-source' },
  session: { viewId: 'sessions.project', needs: 'get-projects' },
  plan: { viewId: 'plan.plan', needs: 'get-project-plan' },
  todos: { viewId: 'plan.todos', needs: 'get-project-plan' },
  files: { viewId: 'files.tree', needs: 'list-project-directory' },
  git: { viewId: 'git.changes', needs: 'get-project-git-info' },
  hg: { viewId: 'git.changes', needs: 'get-project-git-info' },
  queue: { viewId: 'merge-queue.queue', needs: 'get-merge-queue' },
  factory: { viewId: 'factory.main', needs: 'get-factory-state' },
  activity: { viewId: 'activity.main', needs: 'get-activity' },
  knowledge: { viewId: 'knowledge.graph', needs: 'get-knowledge-status' },
  env: { viewId: 'files.env', needs: 'project-env-files' },
  settings: { viewId: 'projects.settings', needs: 'update-project' },
};

/** The commands that go to a tab of the project in front: the same as asking for the tab. */
const TAB_OF: Readonly<Partial<Record<string, ProjectTab>>> = {
  'project-overview': 'overview',
  'project-sessions': 'session',
  'project-plan': 'plan',
  'project-todos': 'todos',
  'project-files': 'files',
  'project-git': 'git',
};

/** Each opens a window of the app's own. */
const NOT_HERE: ReadonlySet<string> = new Set(['session-window', 'detach-sidebar']);

const offered = (id: string, { commands }: Here): Doing | null => commands.find((command) => command.id === id)?.run ?? null;

/** An engine that cannot tell has Git. */
async function hasRepository(link: Link, projectId: string, vcs: 'git' | 'hg'): Promise<boolean> {
  const answer: ProjectVcs = link.has('get-project-vcs') ? await link.request('get-project-vcs', projectId) : {};
  return answer.ok ? answer[vcs] === true : vcs === 'git';
}

async function hasTab(link: Link, projectId: string, tab: ProjectTab): Promise<boolean> {
  if (tab === 'git' || tab === 'hg') return hasRepository(link, projectId, tab);
  if (tab !== 'activity' || !link.has('get-activity-settings')) return true;
  const settings = await link.request('get-activity-settings', projectId);
  return !('error' in settings) && settings.view && settings.index;
}

async function toTab(projectId: string | undefined, tab: ProjectTab, { link, data, open }: Here): Promise<Doing | null> {
  const { viewId, needs } = TABS[tab];
  if (!projectId || !data.projects.some((project) => project.id === projectId) || !link.has(needs)) return null;
  if (!(await hasTab(link, projectId, tab))) return null;
  return () => {
    if (tab === 'git' || tab === 'hg') chooseVcs(projectId, tab);
    open(viewId, { projectId });
  };
}

/** One just started may run before the lists drawn here have it: the engine is asked, as the desktop reads them again. */
async function runsInEngine(link: Link, sessionId: string): Promise<boolean> {
  const states = await link.request('get-session-states');
  const state = liveFromStates(isList(states) ? states : [])[sessionId];
  return state !== undefined && !state.exited;
}

/** A stopped session of an agent shows its messages. A terminal has none: opened again, it would start again. */
async function toSession(sessionId: string, { link, data, open }: Here): Promise<Doing | null> {
  const session = sessionsOf(data).find((one) => one.sessionId === sessionId);
  const running = isOpen(data, sessionId) || (await runsInEngine(link, sessionId));
  if (!running && (!session || session.type === 'terminal')) return null;
  return () => open(running ? 'terminal.live' : 'sessions.chat', { sessionId });
}

/** A file of one of the project's folders, in the editor of its files. */
async function toFile({ projectId, folder, path }: Extract<AppCommand, { kind: 'file' }>, { link, data, open }: Here): Promise<Doing | null> {
  if (!data.projects.some((project) => project.id === projectId) || !link.has('read-project-file')) return null;
  const roots = filesRoots(await readProject(link, projectId));
  return roots.some((root) => root.path === folder) ? () => open('files.editor', { projectId, folder, focusOn: { path } }) : null;
}

const STEP_MS = 50;
const SHOWN_MS = 600;

/** Until the terminal is drawn, or for a moment: the improver then says why it could not read the prompt. */
async function until(isShown: () => boolean): Promise<void> {
  const end = Date.now() + SHOWN_MS;
  while (!isShown() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, STEP_MS));
}

/** The prompt is read only from a terminal on screen (ui/prompt-box.ts): it comes there first. */
function improve(look: Look): Doing | null {
  const here = look();
  const { sessionId } = here.target;
  if (!sessionId || !isOpen(here.data, sessionId) || !offered('improve-prompt', here)) return null;
  return async () => {
    here.open('terminal.live', { sessionId });
    await until(() => look().canRead(sessionId));
    offered('improve-prompt', look())?.();
  };
}

const hasAnotherSession = ({ data, target }: Here): boolean => sessionsOf(data).some(({ sessionId }) => sessionId !== target.sessionId && isOpen(data, sessionId));

/** What does it, at once or once the engine has said what the project has. */
type Found = Doing | null | Promise<Doing | null>;

function byCommand(id: string, look: Look): Found {
  const here = look();
  if (NOT_HERE.has(id)) return null;
  const tab = TAB_OF[id];
  if (tab) return toTab(here.target.projectId, tab, here);
  if (id === 'improve-prompt') return improve(look);
  if ((id === 'previous-session' || id === 'next-session') && !hasAnotherSession(here)) return null;
  return offered(id, here);
}

/** What does it here, or null when there is nothing here to do it on. */
function doingOf(asked: AppCommand, look: Look): Found {
  switch (asked.kind) {
    case 'command':
      return byCommand(asked.id, look);
    case 'tab':
      return toTab(look().target.projectId, asked.tab, look());
    case 'project':
      return toTab(asked.projectId, asked.tab ?? 'overview', look());
    case 'session':
      return toSession(asked.sessionId, look());
    case 'file':
      return toFile(asked, look());
    case 'settings':
      return offered(asked.page ? `settings:${asked.page}` : 'settings', look());
  }
}

/** Whether it was done. Looked at again after what took time: the page may have changed under it. */
export async function runAsked(asked: AskedAppCommand, look: Look): Promise<boolean> {
  const mayBegin = (): boolean => Date.now() <= asked.until && !look().isBusy;
  if (!mayBegin()) return false;
  const doing = await doingOf(asked, look);
  if (!doing || !mayBegin()) return false;
  await doing();
  return true;
}
