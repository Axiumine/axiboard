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
import { selectProjectFile } from '../project-page/project-files';
import { call } from '../project-page/shell-page';
import { own } from '../project-page/tabs-calls';
import { prTabState } from '../pull-requests/tab';
import { wantPr } from '../pull-requests/wanted-pr';
import { Gone, showTab, type Handlers, type Run } from './action-run';
import { readSourcesAgain } from './use-sources';

/** A view of the Git tab, on one repository when it is named; `want` is what to open in it. */
const showGit = (run: Run, view: string, repoPath?: string, want?: () => void): Promise<void> => showTab(run, 'git', () => {
  setProjectGitView(run.project, view, repoPath);
  want?.();
});

/** What was pressed is not open any more, as the view it opened found out: the widget's row is old. */
const rowIsOld = ({ project, sources }: Run) => (): void => { void readSourcesAgain(project.id, sources); };

const inside = (root: string, path: string): boolean => path.startsWith(root) && /^[\\/]/.test(path.slice(root.length));

/** A file of the project's folder or of an attached one, in the Files tab: `path` is whole, or from the project's folder. */
function openFile({ path }: { path: string }, run: Run): Promise<void> {
  const { project } = run;
  const roots = [project.root, ...(project.folders ?? []).map(folder => folder.path)].filter(one => inside(one, path));
  // The innermost: a folder can be inside another.
  const root = roots.toSorted((a, b) => b.length - a.length).at(0);
  if (!root && /^([\\/]|[A-Za-z]:)/.test(path)) throw new Error('This file is not in a folder of the project.');
  return showTab(run, 'files', () => selectProjectFile(project, root ? path.slice(root.length + 1) : path, root));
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
  'open-tab': ({ tab, view, repoPath }, run) => (tab === 'git' && view ? showGit(run, view, repoPath) : showTab(run, tab)),
  'open-session': openSession,
  'open-file': openFile,
  'open-url': async ({ url }) => { await window.api.openExternal(url); },
  'open-pull-request': ({ repoPath, number }, run) => showGit(run, 'pulls', repoPath, () => {
    // What the view said of another one is over.
    prTabState(run.project.id).notice = null;
    wantPr(run.project.id, repoPath, { number, onGone: rowIsOld(run) });
  }),
  'open-merge-request': ({ repoPath, iid }, run) => showGit(run, 'gitlab-mrs', repoPath, () => { wantMr(run.project.id, repoPath, { iid, onGone: rowIsOld(run) }); }),
  'open-job': ({ jobId }, run) => showTab(run, 'factory', () => { wantJob(run.project.id, jobId); }),
  'new-session': (_, { project, anchor }) => { call.showNewSessionMenu(project, null, anchor); },
  'pick-task': (_, { project, anchor }) => { call.showTaskPopover(call.taskPseudoProject(project), anchor); },
  'write-file': ({ name }, run) => (name === 'note.md' ? call.openProjectNote(run.project) : showTab(run, 'files', () => { selectProjectFile(run.project, name); })),
  'start-plan-item': startPlanItem,
  'review-activity': (_, { project }) => { scheduleReview(project); },
  // The app has no login of its own: the view says how to sign in, with the command of the service.
  'sign-in': ({ service }, run) => showGit(run, service === 'gitlab' ? 'gitlab-mrs' : 'pulls'),
};
