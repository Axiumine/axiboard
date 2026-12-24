// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { Linking } from 'react-native';

import { reviewActivity } from '@/activity/queries';
import { openMergeRequest } from '@/components/gitlab/parts';
import { useJobStore } from '@/factory/job-store';
import { openNote } from '@/notes/panel';
import { phaseItemPrompt, phasePrompt, projectSessions, todoPrompt, type ProjectPlan } from '@/projects/model';
import { act } from '@/projects/queries';
import { useProjectUiStore } from '@/projects/ui-store';
import { useViewPrefs } from '@/sessions/list-prefs';
import { useConnection } from '@/store/connection';
import { listPatch } from '@axiboard/shared/overview/list-view';
import { placeOfFile } from '@axiboard/shared/overview/paths';
import type { Action } from '@axiboard/shared/overview/types';
import { active } from '@axiboard/shared/plan-entries';
import type { FactoryStateDto } from '@axiboard/shared/remote/dto-factory';
import { Gone, showTab, type Handlers, type Run } from './action-run';
import { GIT_OPENERS, showRepositories } from './git-openers';

// The actions of the widgets that open something: a tab, a session, a file, a screen, a sheet.

type Of<O extends Action['op']> = Extract<Action, { op: O }>;

/** A view of the Git tab, on one repository when it is named. */
const showGit = (run: Run, view: string, repoPath?: string): void => showRepositories(run, { vcs: 'git', view, repoPath });

/** A repository as its screens take it. Without a remote they read the one the computer reads by itself, as the widgets do. */
const placeOf = ({ page }: Run, repoPath: string) => ({ projectId: page.project.id, folder: repoPath });

/** The Files tab goes to a folder of the project when it is named. */
function openTab({ tab, view, repoPath }: Of<'open-tab'>, run: Run): void {
  if ((tab === 'git' || tab === 'hg') && view) {
    showRepositories(run, { vcs: tab, view, repoPath });
    return;
  }
  showTab(run, tab, () => {
    const { get, patch } = useProjectUiStore.getState();
    const { id } = run.page.project;
    if (tab === 'files' && repoPath) patch(id, { files: { ...get(id).files, root: repoPath } });
  });
}

/** A file of the project's folder or of an attached one: `path` is whole, or from the project's folder. */
function openFile({ path }: { path: string }, { page: { project } }: Run): void {
  const file = placeOfFile([project.root, ...project.folders.map((folder) => folder.path)], path);
  if (!file) throw new Error('This file is not in a folder of the project.');
  router.push({ pathname: '/file', params: { root: file.root ?? project.root, path: file.path } });
}

function openSession({ id }: Of<'open-session'>, { page }: Run): void {
  const isHere = projectSessions(page.project).some(({ sessionId }) => sessionId === id) || id in useConnection.getState().live;
  if (!isHere) throw new Gone('This session is no longer here.');
  page.openSession(id);
}

/** The cards of the project's Session tab, which it has even while no session runs. */
function openSessions(action: Of<'open-sessions'>, { page }: Run): void {
  if (!page.hasSessions) throw new Error('The sessions are in the main window.');
  const prefs = useViewPrefs.getState();
  prefs.change('project', listPatch(action, prefs.project.group.collapsed));
  useProjectUiStore.getState().patch(page.project.id, { sessionsMode: 'cards' });
  page.selectTab('session');
}

function openUrl({ url }: Of<'open-url'>): Promise<unknown> {
  if (!/^https?:\/\//i.test(url)) throw new Error('This link cannot be opened.');
  return Linking.openURL(url);
}

/** The sheet of the CLIs that can start on a phase, an item or a todo, as in their own tab. */
async function startPlanItem({ file, id }: Of<'start-plan-item'>, { page }: Run): Promise<void> {
  const data = await act<ProjectPlan>('get-project-plan', [page.project.id]);
  if (file === 'todos') {
    const todo = active(data.todos).find((one) => one.id === id);
    if (!todo) throw new Gone('This todo is no longer there.');
    page.start({ title: todo.text, prompt: todoPrompt(data, todo), planItem: { file, itemText: todo.text } }, id);
    return;
  }
  for (const phase of active(data.plan.phases)) {
    const item = phase.items.find((one) => one.id === id);
    if (item) page.start({ title: item.text, prompt: phaseItemPrompt(data, phase, item), planItem: { file, itemText: item.text } }, id);
    else if (phase.id === id) page.start({ title: phase.title, prompt: phasePrompt(data, phase), planItem: { file, itemText: phase.title } }, id);
    else continue;
    return;
  }
  throw new Gone('This item is no longer in the plan.');
}

/** The tab shows nothing of a job that is not there, so it is looked for before; a computer that does not answer has the tab say so. */
async function openJob({ jobId }: Of<'open-job'>, run: Run): Promise<void> {
  const { id } = run.page.project;
  const state = await act<FactoryStateDto>('get-factory-state', [id]).catch(() => null);
  if (state && !state.jobs.some((job) => job.id === jobId)) throw new Gone('This job is no longer there.');
  showTab(run, 'factory', () => {
    const jobs = useJobStore.getState();
    jobs.view(id, 'jobs');
    jobs.show(id, jobId);
  });
}

export const OPENERS: Handlers = {
  ...GIT_OPENERS,
  'open-tab': openTab,
  'open-session': openSession,
  'open-sessions': openSessions,
  'open-file': openFile,
  'open-url': openUrl,
  'open-pull-request': ({ repoPath, number }, run) => { router.push({ pathname: '/pulls/[number]', params: { ...placeOf(run, repoPath), number: String(number) } }); },
  'open-merge-request': ({ repoPath, iid }, run) => { openMergeRequest({ ...placeOf(run, repoPath), remote: undefined }, iid); },
  'open-issue': ({ repoPath, number }, run) => { router.push({ pathname: '/issues/[number]', params: { ...placeOf(run, repoPath), number: String(number) } }); },
  'open-run': ({ repoPath, runId }, run) => { router.push({ pathname: '/actions/run/[id]', params: { ...placeOf(run, repoPath), id: String(runId) } }); },
  'open-job': openJob,
  'turn-on': ({ what }, run) => showTab(run, what),
  'open-signal': (signal, run) => showTab(run, 'activity', () => {
    useProjectUiStore.getState().patch(run.page.project.id, { activityView: 'search', activitySignal: { kind: signal.kind, subject: signal.subject } });
  }),
  'open-schedule': ({ id }, { page }) => { router.push({ pathname: '/schedule', params: { projectId: page.project.id, id } }); },
  'open-agent-setup': (_, { page }) => { router.push({ pathname: '/agent-setup', params: { id: page.project.id } }); },
  'new-session': (_, { page }) => { router.push({ pathname: '/new', params: { target: `p:${page.project.id}` } }); },
  'pick-task': (_, { page }) => { router.push({ pathname: '/tasks', params: { projectId: page.project.id } }); },
  'write-file': ({ name }, { page: { project } }) => {
    if (name === 'note.md') openNote(project.id);
    else router.push({ pathname: '/file', params: { root: project.root, path: name, isNew: '1' } });
  },
  'start-plan-item': startPlanItem,
  'review-activity': async (_, { page }) => { page.openSession(await reviewActivity(page.project.id)); },
  // This app has no login of a service: the view says how to sign in, on the computer.
  'sign-in': ({ service }, run) => showGit(run, service === 'gitlab' ? 'gitlab-mrs' : 'pulls'),
};
