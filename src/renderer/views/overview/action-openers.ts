// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the widgets that open something: a tab, a session, a file, a page, a menu.
import type { Action } from '../../../../shared/src/overview/types';
import { openInApp } from '../../app/shell/open-in-app';
import { openSessions, sessionMap } from '../../app/shell/state';
import { scheduleReview } from '../activity/open-session';
import { wantJob } from '../factory/pending-job';
import { setProjectGitView } from '../git-workspace/workspace';
import { wantMr } from '../gitlab/mrs/wanted-mr';
import { active, itemPrompt } from '../project-page/plan-model';
import { openProjectFileInEditor } from '../project-page/project-files';
import { call } from '../project-page/shell-page';
import type { ShellProject } from '../project-page/shell-state';
import { own } from '../project-page/tabs-calls';
import { prRepoState, prTabState } from '../pull-requests/tab';
import { Gone, showTab, type Handlers, type Run } from './action-run';

/** The Git tab on one of its views, and on one repository when it is named. */
async function showGit(project: ShellProject, view: string, repoPath?: string): Promise<void> {
  setProjectGitView(project, view, repoPath);
  await showTab(project, 'git');
}

const inside = (root: string, path: string): boolean => path.startsWith(root) && /^[\\/]/.test(path.slice(root.length));

/** A file of the project's folder or of an attached one, in the Files tab: `path` is whole, or from the project's folder. */
function openFile({ path }: { path: string }, { project }: Run): void {
  const roots = [project.root, ...(project.folders ?? []).map(folder => folder.path)].filter(one => inside(one, path));
  // The innermost: a folder can be inside another.
  const root = roots.toSorted((a, b) => b.length - a.length).at(0);
  if (root) openProjectFileInEditor(project, path.slice(root.length + 1), root);
  else if (/^([\\/]|[A-Za-z]:)/.test(path)) throw new Error('This file is not in a folder of the project.');
  else openProjectFileInEditor(project, path);
}

function openSession({ id }: { id: string }): void {
  if (!sessionMap().has(id) && !openSessions.has(id)) throw new Gone('This session is no longer here.');
  openInApp({ kind: 'session', sessionId: id });
}

/** The menu of the CLIs that can start on a phase, an item or a todo, as in their own tab. */
async function startPlanItem({ file, id }: Extract<Action, { op: 'start-plan-item' }>, { project, anchor }: Run): Promise<void> {
  const { data, error } = await own.loadProjectPlan(project);
  if (!data) throw new Error(error ?? 'Could not read the plan');
  if (file === 'todos') {
    const todo = active(data.todos).find(one => one.id === id);
    if (!todo) throw new Gone('This todo is no longer there.');
    own.showStartItemMenu(project, 'todos', todo.text, own.todoPrompt(data, todo), anchor);
    return;
  }
  for (const phase of active(data.plan?.phases)) {
    const item = phase.items.find(one => one.id === id);
    if (item) own.showStartItemMenu(project, 'plan', item.text, itemPrompt(data, phase, item), anchor);
    else if (phase.id === id) own.showStartItemMenu(project, 'plan', phase.title, own.phasePrompt(data, phase), anchor);
    else continue;
    return;
  }
  throw new Gone('This item is no longer in the plan.');
}

export const OPENERS: Handlers = {
  'open-tab': async ({ tab, view, repoPath }, { project }) => {
    if (tab === 'git' && view) await showGit(project, view, repoPath);
    else await showTab(project, tab);
  },
  'open-session': openSession,
  'open-file': openFile,
  'open-url': async ({ url }) => { await window.api.openExternal(url); },
  'open-pull-request': async ({ repoPath, number }, { project }) => {
    prRepoState(project.id, prTabState(project.id), repoPath).expanded.add(number);
    await showGit(project, 'pulls', repoPath);
  },
  'open-merge-request': async ({ repoPath, iid }, { project }) => {
    wantMr(project.id, repoPath, iid);
    await showGit(project, 'gitlab-mrs', repoPath);
  },
  'open-job': async ({ jobId }, { project }) => {
    wantJob(project.id, jobId);
    await showTab(project, 'factory');
  },
  'new-session': (_, { project, anchor }) => { call.showNewSessionMenu(project, null, anchor); },
  'pick-task': (_, { project, anchor }) => { call.showTaskPopover(call.taskPseudoProject(project), anchor); },
  'write-file': ({ name }, { project }) => {
    if (name === 'note.md') call.openProjectNote(project);
    else openProjectFileInEditor(project, name);
  },
  'start-plan-item': startPlanItem,
  'review-activity': (_, { project }) => { scheduleReview(project); },
  // The app has no login of its own: the view says how to sign in, with the command of the service.
  'sign-in': async ({ service }, { project }) => { await showGit(project, service === 'gitlab' ? 'gitlab-mrs' : 'pulls'); },
};
