// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the widgets that open something: a tab, a session, a file, a page, a menu.
import { goneText } from '../../../../shared/src/factory-job-actions';
import type { Action } from '../../../../shared/src/overview/types';
import { turnToPage } from '../actions/tab/mount';
import { wantedRuns } from '../actions/tab/wanted-run';
import { wantAsk, wantJob } from '../factory/pending-job';
import { wantedMrs } from '../gitlab/mrs/wanted-mr';
import { wantedPipelines } from '../gitlab/pipelines/wanted-pipeline';
import { wantedGitlabIssues, wantedIssues } from '../issues/wanted-issue';
import { wantEnvFolder } from '../project-env/wanted-folder';
import { active, itemPrompt } from '../project-page/plan-model';
import { selectFilesFolder } from '../project-page/project-files';
import { wantPhase } from '../project-page/wanted-phase';
import { call } from '../project-page/shell-page';
import { own } from '../project-page/tabs-calls';
import { prTabState } from '../pull-requests/tab';
import { wantPr } from '../pull-requests/wanted-pr';
import { Gone, showTab, whileHere, type Handlers, type Run } from './action-run';
import { showActivity, showActivitySettings } from './activity-actions';
import { GIT_OPENERS, rowIsOld, showGit, showRepositories } from './git-openers';
import { showKnowledge } from './knowledge-actions';
import { openFile, writeFile } from './open-file';
import { PROJECT_OPENERS } from './project-openers';
import { SESSION_OPENERS } from './session-openers';

/** The Plan tab, on a phase. */
async function showPhase(run: Run, id: string): Promise<boolean> {
  const say = await whileHere(run, wantPhase(run.project, id));
  if (!say) throw new Gone('This phase is no longer in the plan.');
  return showTab(run, 'plan', say);
}

/** A tab, and in it the view, the thing or the folder that is named. */
function openTab(action: Extract<Action, { op: 'open-tab' }>, run: Run): Promise<boolean> {
  const { tab, view, repoPath } = action;
  if (view && (tab === 'git' || tab === 'hg')) return showRepositories(run, { vcs: tab, view, repoPath });
  if (view && tab === 'plan') return showPhase(run, view);
  if (tab === 'activity') return showActivity(run);
  if (tab === 'knowledge') return showKnowledge(action, run);
  return showTab(run, tab, () => {
    if (tab === 'files' && repoPath) selectFilesFolder(run.project, repoPath);
    if (tab === 'env' && repoPath) wantEnvFolder(run.project.id, repoPath);
  });
}

/** The page of a run of GitHub Actions, or of a pipeline of GitLab. */
function openRun({ repoPath, runId, service }: Extract<Action, { op: 'open-run' }>, run: Run): Promise<boolean> {
  const { project } = run;
  const onGone = rowIsOld(run);
  if (service === 'gitlab')
    return showGit(run, 'gitlab-pipelines', repoPath, () => {
      wantedPipelines.want(project.id, repoPath, { id: runId, onGone });
    });
  return showGit(run, 'actions', repoPath, () => {
    turnToPage(project, repoPath, { kind: 'run', runId, attempt: null, tab: 'summary' });
    wantedRuns.want(project.id, repoPath, { runId, onGone });
  });
}

/** The menu of the CLIs that can start on a phase, an item or a todo, as in their own tab. */
async function startPlanItem({ file, id }: Extract<Action, { op: 'start-plan-item' }>, run: Run): Promise<void> {
  const { project, anchor } = run;
  const { data, error } = await whileHere(run, own.loadProjectPlan(project));
  if (!data) throw new Error(error ?? 'Could not read the plan');
  if (file === 'todos') {
    const todo = active(data.todos).find((one) => one.id === id);
    if (!todo) throw new Gone('This todo is no longer there.');
    own.showStartItemMenu(project, { kind: 'todos', itemText: todo.text, prompt: own.todoPrompt(data, todo) }, anchor);
    return;
  }
  for (const phase of active(data.plan?.phases)) {
    const item = phase.items.find((one) => one.id === id);
    if (item) own.showStartItemMenu(project, { kind: 'plan', itemText: item.text, prompt: itemPrompt(data, phase, item) }, anchor);
    else if (phase.id === id) own.showStartItemMenu(project, { kind: 'plan', itemText: phase.title, prompt: own.phasePrompt(data, phase) }, anchor);
    else continue;
    return;
  }
  throw new Gone('This item is no longer in the plan.');
}

/** The tab shows nothing of a job that is not there, nor of a question that has its answer, so it is looked for before. */
async function openJob({ jobId, at }: Extract<Action, { op: 'open-job' }>, run: Run): Promise<boolean> {
  const { id } = run.project;
  const state = await whileHere(run, window.api.getFactoryState(id));
  const gone =
    'error' in state
      ? null
      : goneText(
          state.jobs.find((job) => job.id === jobId),
          at,
        );
  if (gone) throw new Gone(gone);
  return showTab(run, 'factory', () => {
    if (at) wantAsk(id, jobId, at);
    else wantJob(id, jobId);
  });
}

export const OPENERS = {
  ...GIT_OPENERS,
  ...SESSION_OPENERS,
  'open-tab': openTab,
  'open-file': openFile,
  'open-url': async ({ url }) => {
    await window.api.openExternal(url);
  },
  'open-pull-request': ({ repoPath, number, url }, run) =>
    url
      ? window.api.openExternal(url)
      : showGit(run, 'pulls', repoPath, () => {
          // What the view said of another one is over.
          prTabState(run.project.id).notice = null;
          wantPr(run.project.id, repoPath, { number, onGone: rowIsOld(run) });
        }),
  'open-merge-request': ({ repoPath, iid, isMerged }, run) =>
    showGit(run, 'gitlab-mrs', repoPath, () => {
      wantedMrs.want(run.project.id, repoPath, { iid, onGone: isMerged ? null : rowIsOld(run) });
    }),
  'open-issue': ({ repoPath, number, service }, run) =>
    showGit(run, service === 'gitlab' ? 'gitlab-issues' : 'issues', repoPath, () => {
      (service === 'gitlab' ? wantedGitlabIssues : wantedIssues).want(run.project.id, repoPath, { number, onGone: rowIsOld(run) });
    }),
  'open-run': openRun,
  'open-deployments': ({ repoPath }, run) =>
    showGit(run, 'actions', repoPath, () => {
      turnToPage(run.project, repoPath, { kind: 'deployments' });
    }),
  'open-job': openJob,
  'turn-on': ({ what }, run) => (what === 'activity' ? showActivitySettings(run) : showTab(run, what)),
  'new-session': (_, { project, anchor }) => {
    call.showNewSessionMenu(project, null, anchor);
  },
  'pick-task': (_, { project, anchor }) => {
    call.showTaskPopover(call.taskPseudoProject(project), anchor);
  },
  'write-file': (action, run) => (action.name === 'note.md' ? call.openProjectNote(run.project) : writeFile(action, run)),
  'start-plan-item': startPlanItem,
  // The app has no login of its own: the view says how to sign in, with the command of the service.
  'sign-in': ({ service }, run) => showGit(run, service === 'gitlab' ? 'gitlab-mrs' : 'pulls'),
  ...PROJECT_OPENERS,
} satisfies Partial<Handlers>;
