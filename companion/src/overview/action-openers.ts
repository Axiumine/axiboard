// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { Linking } from 'react-native';

import { DEFAULT_PERIOD } from '@/activity/model';
import { reviewActivity } from '@/activity/queries';
import { openIssue as openGitlabIssue, openMergeRequest, openPipeline, refParams } from '@/components/gitlab/parts';
import { openSymbol } from '@/components/knowledge/views';
import { seekJob } from '@/factory/job-store';
import { openNote } from '@/notes/panel';
import { phaseItemPrompt, phasePrompt, projectSessions, todoPrompt, type ProjectPlan } from '@/projects/model';
import { act } from '@/projects/queries';
import { rememberScroll, useProjectUiStore } from '@/projects/ui-store';
import { useViewPrefs } from '@/sessions/list-prefs';
import { useConnection } from '@/store/connection';
import { goneText } from '@axiboard/shared/factory-job-actions';
import { listPatch } from '@axiboard/shared/overview/list-view';
import { baseName, placeOfFile } from '@axiboard/shared/overview/paths';
import type { Action } from '@axiboard/shared/overview/types';
import { active } from '@axiboard/shared/plan-entries';
import type { FactoryStateDto } from '@axiboard/shared/remote/dto-factory';
import type { ForgesAnswer } from '@axiboard/shared/remote/dto-issues';
import { Gone, showTab, type Handlers, type Run } from './action-run';
import { GIT_OPENERS, showRepositories } from './git-openers';
import { remoteOf, remoteOfPull } from './pinned-remote';

// The actions of the widgets that open something: a tab, a session, a file, a screen, a sheet.

/** The computer may ask glab, which asks every server it is signed in to (git/forges.ts). */
const FORGES_TIMEOUT_MS = 75_000;

type Of<O extends Action['op']> = Extract<Action, { op: O }>;

/** A view of the Git tab, on one repository when it is named. */
const showGit = (run: Run, view: string, repoPath?: string): Promise<void> => showRepositories(run, { vcs: 'git', view, repoPath });

/** The Plan tab, on a phase. */
async function showPhase(run: Run, id: string): Promise<void> {
  const { project } = run.page;
  const { plan } = await act<ProjectPlan>('get-project-plan', [project.id]);
  if (!run.page.isInView()) return;
  if (!plan.phases.some((phase) => phase.id === id)) throw new Gone('This phase is no longer in the plan.');
  showTab(run, 'plan', () => {
    // Where the tab was left would win over the phase.
    rememberScroll(project.id, 'plan', 0);
    useProjectUiStore.getState().patch(project.id, { planPhase: { id } });
  });
}

/** A repository as its screens take it, on the remote it was read from. */
const placeOf = (run: Run, repoPath: string, service: 'github' | 'gitlab' = 'github') => ({ projectId: run.page.project.id, folder: repoPath, remote: remoteOf(run, service, repoPath) });

/** A tab, and in it the view, the thing or the folder that is named. */
function openTab({ tab, view, repoPath }: Of<'open-tab'>, run: Run): void | Promise<void> {
  if (view && (tab === 'git' || tab === 'hg')) return showRepositories(run, { vcs: tab, view, repoPath });
  if (view && tab === 'plan') return showPhase(run, view);
  return showTab(run, tab, () => {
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

function openSession({ id, title }: Of<'open-session'>, { page }: Run): void {
  const isHere = projectSessions(page.project).some(({ sessionId }) => sessionId === id) || id in useConnection.getState().live;
  if (isHere) page.openSession(id);
  else if (title) throw new Error('This session is no longer in the lists of the project: its conversation can be read on the computer.');
  else throw new Gone('This session is no longer here.');
}

/** The activity is turned on in the project's settings: they open at that part. */
function showActivitySettings(run: Run): void {
  showTab(run, 'settings', () => {
    const { id } = run.page.project;
    // Where the tab was left would win over that part of it.
    rememberScroll(id, 'settings', 0);
    useProjectUiStore.getState().patch(id, { settingsPart: { part: 'activity' } });
  });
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
  if (!page.isInView()) return;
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

/** The tab shows nothing of a job that is not there, nor of a question that has its answer, so it is looked for before; a computer that does not answer has the tab say so. */
async function openJob({ jobId, at }: Of<'open-job'>, run: Run): Promise<void> {
  const { id } = run.page.project;
  const state = await act<FactoryStateDto>('get-factory-state', [id]).catch(() => null);
  if (!run.page.isInView()) return;
  const gone =
    state &&
    goneText(
      state.jobs.find((job) => job.id === jobId),
      at,
    );
  if (gone) throw new Gone(gone);
  showTab(run, 'factory', () => {
    // Where the tab was left would win over the job.
    rememberScroll(id, 'factory', 0);
    seekJob(id, { jobId, at });
  });
}

/** The changes of the project's repositories, or of one, each with its Commit. */
function commit({ repoPath }: Of<'commit'>, { page: { project } }: Run): void {
  router.push({ pathname: '/git', params: { projectId: project.id, title: project.name, ...(repoPath && { folder: repoPath }) } });
}

/** The screen of a new pull request or merge request, after which repository when there is more than one. */
async function newPullRequest({ repoPath }: Of<'new-pull-request'>, run: Run): Promise<void> {
  const { repositories = [] } = await act<ForgesAnswer>('get-project-forges', [run.page.project.id], { timeoutMs: FORGES_TIMEOUT_MS });
  if (!run.page.isInView()) return;
  const open = (pathname: '/pulls/new' | '/gitlab/new-mr', folder: string) => () => {
    router.push({ pathname, params: { projectId: run.page.project.id, folder } });
  };
  const options = repositories
    .filter(({ path }) => !repoPath || path === repoPath)
    .flatMap(({ path, github, gitlab }) => [...(github ? [{ label: `${baseName(path)} · GitHub`, onPress: open('/pulls/new', path) }] : []), ...(gitlab ? [{ label: `${baseName(path)} · GitLab`, onPress: open('/gitlab/new-mr', path) }] : [])]);
  const only = options.at(0);
  if (!only) throw new Error('No repository of this project is on GitHub or on GitLab.');
  if (options.length === 1) only.onPress();
  else run.page.choose('Open a pull request in', options);
}

const PAGES = { stats: '/(tabs)/stats', 'task-manager': '/(tabs)/processes' } as const;

function openPage({ page: name }: Of<'open-page'>, { page }: Run): void {
  if (name === 'schedules') router.push({ pathname: '/schedules', params: { projectId: page.project.id } });
  else router.push(PAGES[name]);
}

export const OPENERS = {
  ...GIT_OPENERS,
  'open-tab': openTab,
  'open-session': openSession,
  'open-sessions': openSessions,
  'open-file': openFile,
  'open-url': openUrl,
  'open-pull-request': ({ repoPath, number }, run) => {
    router.push({ pathname: '/pulls/[number]', params: { ...refParams({ ...placeOf(run, repoPath), remote: remoteOfPull(run, repoPath, number) }), number: String(number) } });
  },
  'open-merge-request': ({ repoPath, iid }, run) => {
    openMergeRequest(placeOf(run, repoPath, 'gitlab'), iid);
  },
  'open-issue': ({ repoPath, number, service }, run) => {
    if (service === 'gitlab') openGitlabIssue(placeOf(run, repoPath, service), number);
    else router.push({ pathname: '/issues/[number]', params: { ...refParams(placeOf(run, repoPath)), number: String(number) } });
  },
  'open-run': ({ repoPath, runId, service }, run) => {
    if (service === 'gitlab') openPipeline(placeOf(run, repoPath, service), runId);
    else router.push({ pathname: '/actions/run/[id]', params: { ...refParams(placeOf(run, repoPath)), id: String(runId) } });
  },
  'open-deployments': ({ repoPath }, run) => {
    router.push({ pathname: '/actions/deployments', params: refParams(placeOf(run, repoPath)) });
  },
  'open-job': openJob,
  'turn-on': ({ what }, run) => (what === 'activity' ? showActivitySettings(run) : showTab(run, what)),
  'open-signal': (signal, run) =>
    showTab(run, 'activity', () => {
      // Over the period it was counted in.
      useProjectUiStore.getState().patch(run.page.project.id, { activityPeriod: DEFAULT_PERIOD, activityView: 'search', activitySignal: { kind: signal.kind, subject: signal.subject } });
    }),
  'open-symbol': ({ folder, name }, { page }) => {
    openSymbol(page.project.id, folder, name);
  },
  'open-schedule': ({ id }, { page }) => {
    router.push({ pathname: '/schedule', params: { projectId: page.project.id, id } });
  },
  'open-page': openPage,
  commit: commit,
  'new-pull-request': newPullRequest,
  'open-agent-setup': (_, { page }) => {
    router.push({ pathname: '/agent-setup', params: { id: page.project.id } });
  },
  'new-session': (_, { page }) => {
    router.push({ pathname: '/new', params: { target: `p:${page.project.id}` } });
  },
  'pick-task': (_, { page }) => {
    router.push({ pathname: '/tasks', params: { projectId: page.project.id } });
  },
  'write-file': ({ name }, { page: { project } }) => {
    if (name === 'note.md') openNote(project.id);
    else router.push({ pathname: '/file', params: { root: project.root, path: name, isNew: '1' } });
  },
  'start-plan-item': startPlanItem,
  'review-activity': async (_, { page }) => {
    const id = await reviewActivity(page.project.id);
    if (page.isInView()) page.openSession(id);
  },
  // This app has no login of a service: the view says how to sign in, on the computer.
  'sign-in': ({ service }, run) => showGit(run, service === 'gitlab' ? 'gitlab-mrs' : 'pulls'),
} satisfies Partial<Handlers>;
