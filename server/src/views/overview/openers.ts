// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the widgets that open something: each goes to the view of its area, with what it is to show first.
import { goneText } from '@axiboard/shared/factory-job-actions';
import { placeOfFile } from '@axiboard/shared/overview/paths';
import type { Action, ProjectTabKey } from '@axiboard/shared/overview/types';
import type { Project } from '@axiboard/shared/remote/dto';
import { fieldsOf } from '../../../../src/common/unknown-values';
import { accepted } from '../../ui/attempt';
import { plainText } from '../../ui/plain-text';
import type { ViewTarget } from '../../ui/contract';
import type { Shell } from '../../ui/hooks';
import { VIEW_IDS } from '../links';
import { addressOf } from './link-box';

export type ActionMap = { [O in Action['op']]: Extract<Action, { op: O }> };
export type OpenOp = Extract<keyof ActionMap, `open-${string}` | 'commit' | 'new-pull-request' | 'new-session' | 'pick-task' | 'write-file' | 'turn-on' | 'sign-in'>;

export interface OpenContext {
  readonly shell: Shell;
  readonly projectId: string;
  /** Where 'open-session' goes: the conversation, unless the asker leads to the terminal, as "Needs you" does. */
  readonly sessionView?: string | undefined;
  /** Shows a web address, to open or to copy; without it the address is said. */
  readonly showLink?: ((url: string) => void) | undefined;
}

type Openers = { [K in OpenOp]: (action: ActionMap[K], context: OpenContext) => unknown };

function go({ shell, projectId }: OpenContext, viewId: string, { focusOn, ...target }: Omit<ViewTarget, 'projectId'> = {}): void {
  shell.navigation.open(viewId, { projectId, ...target, ...(focusOn ? { focusOn } : {}) });
}

const inFolder = (folder: string | undefined): Pick<ViewTarget, 'folder'> => (folder ? { folder } : {});

const TABS: Partial<Record<ProjectTabKey, string>> = {
  session: VIEW_IDS.sessions,
  plan: VIEW_IDS.plan,
  todos: VIEW_IDS.todos,
  files: VIEW_IDS.files,
  git: VIEW_IDS.changes,
  hg: VIEW_IDS.changes,
  queue: VIEW_IDS.mergeQueue,
  factory: VIEW_IDS.factory,
  activity: VIEW_IDS.activity,
  env: VIEW_IDS.env,
  settings: VIEW_IDS.settings,
  knowledge: VIEW_IDS.knowledge,
};

/** The views of a tab of the desktop that are views of their own here. */
const TAB_VIEWS: Partial<Record<string, string>> = { pulls: VIEW_IDS.pulls, issues: VIEW_IDS.issues, actions: VIEW_IDS.actions, worktrees: VIEW_IDS.worktrees, history: VIEW_IDS.graph, 'gitlab-mrs': VIEW_IDS.mergeRequests };

function openTab({ tab, view, repoPath }: ActionMap['open-tab'], context: OpenContext): void {
  // The view of the plan's tab is a phase.
  if (tab === 'plan' && view) {
    go(context, VIEW_IDS.plan, { focusOn: { phase: view } });
    return;
  }
  const id = (view ? TAB_VIEWS[view] : undefined) ?? TABS[tab];
  if (!id) {
    context.shell.dialogs.notice('This is not a view of the terminal interface.', 'error');
    return;
  }
  go(context, tab === 'settings' && repoPath ? VIEW_IDS.folderSettings : id, inFolder(repoPath));
}

const openPage = ({ page }: ActionMap['open-page'], { shell, projectId }: OpenContext): void => {
  if (page === 'stats') shell.navigation.open(VIEW_IDS.usage, {});
  else if (page === 'task-manager') shell.navigation.open(VIEW_IDS.processes, {});
  else shell.navigation.open(VIEW_IDS.schedules, { projectId });
};

/** A terminal has no browser of its own: the address is shown to be opened or copied. */
function showAddress(url: string, { showLink, shell }: OpenContext): void {
  if (showLink) showLink(url);
  else shell.dialogs.notice(addressOf(url));
}

async function projectIn({ shell, projectId }: OpenContext): Promise<Project> {
  const { projects } = await shell.link.request('get-project-tree', false);
  const project = projects.find((one) => one.id === projectId);
  if (!project) throw new Error('This project is no longer there.');
  return project;
}

/** A file of the project's folder or of an attached one: `path` is whole, or from the project's folder. */
async function openFile({ path }: ActionMap['open-file'], context: OpenContext): Promise<void> {
  const project = await projectIn(context);
  const file = placeOfFile([project.root, ...project.folders.map((folder) => folder.path)], path);
  if (!file) throw new Error('This file is not in a folder of the project.');
  go(context, VIEW_IDS.file, { folder: file.root ?? project.root, focusOn: { path: file.path } });
}

/** One of the project's own files, to write: it is made once it is saved. The note has a view of its own. */
async function writeFile({ name }: ActionMap['write-file'], context: OpenContext): Promise<void> {
  if (name === 'note.md') go(context, VIEW_IDS.note);
  else go(context, VIEW_IDS.file, { folder: (await projectIn(context)).root, focusOn: { path: name, create: '1' } });
}

/** The job is looked for first: what asked for it was read a while ago. */
async function openJob({ jobId, at }: ActionMap['open-job'], context: OpenContext): Promise<void> {
  const state = accepted(await context.shell.link.request('get-factory-state', context.projectId));
  const gone = goneText(
    state.jobs.find((job) => job.id === jobId),
    at,
  );
  if (gone) throw new Error(gone);
  go(context, VIEW_IDS.factory, { focusOn: at ? { jobId, at } : { jobId } });
}

/** What a graph answers for a symbol it has not, and for a folder that has no graph any more. */
const NOT_THERE: ReadonlySet<unknown> = new Set(['not-indexed', 'cbm-tool-error']);

/** The symbol opens only when its graph still has it, as on the desktop: the row that names it may be old. */
async function openSymbol({ folder, name }: ActionMap['open-symbol'], context: OpenContext): Promise<void> {
  const answer = await context.shell.link.request('knowledge-query', context.projectId, folder, 'get_code_snippet', { qualified_name: name, source_mode: 'outline', max_lines: 1 });
  const { code, error } = fieldsOf(answer);
  if (NOT_THERE.has(code)) throw new Error('This function is no longer in the code graph.');
  if (typeof error === 'string' && error) throw new Error(plainText(error));
  go(context, VIEW_IDS.symbol, { folder, focusOn: { name } });
}

export const OPENERS: Openers = {
  'open-tab': openTab,
  'open-commit': ({ repoPath, hash }, context) => go(context, VIEW_IDS.graph, { folder: repoPath, focusOn: { commit: hash } }),
  'open-changes': ({ repoPath, file }, context) => go(context, VIEW_IDS.changes, { ...inFolder(repoPath), ...(file ? { focusOn: { file: file.path } } : {}) }),
  'open-merged': ({ mainPath }, context) => go(context, VIEW_IDS.worktrees, { folder: mainPath, focusOn: { merged: '1' } }),
  'open-session': ({ id }, context) => go(context, context.sessionView ?? VIEW_IDS.session, { sessionId: id }),
  'open-sessions': ({ step, withClosed }, context) => {
    const focusOn: Record<string, string> = {};
    if (step) focusOn['next'] = step;
    if (withClosed) focusOn['closed'] = '1';
    go(context, VIEW_IDS.sessions, { focusOn });
  },
  'open-file': openFile,
  'open-url': ({ url }, context) => showAddress(url, context),
  // One that was merged has an address: the list has the open ones alone.
  'open-pull-request': ({ repoPath, number, url }, context) => (url ? showAddress(url, context) : go(context, VIEW_IDS.pulls, { folder: repoPath, focusOn: { number: String(number) } })),
  'open-merge-request': ({ repoPath, iid }, context) => go(context, VIEW_IDS.mergeRequests, { folder: repoPath, focusOn: { iid: String(iid) } }),
  'open-issue': ({ repoPath, number, service }, context) => go(context, service === 'gitlab' ? VIEW_IDS.gitlabIssues : VIEW_IDS.issues, { folder: repoPath, focusOn: { number: String(number) } }),
  'open-run': ({ repoPath, runId, service }, context) => (service === 'gitlab' ? go(context, VIEW_IDS.pipelines, { folder: repoPath, focusOn: { pipeline: String(runId) } }) : go(context, VIEW_IDS.actions, { folder: repoPath, focusOn: { run: String(runId) } })),
  'open-deployments': ({ repoPath }, context) => go(context, VIEW_IDS.actions, { folder: repoPath, focusOn: { page: 'deployments' } }),
  'open-job': openJob,
  'open-signal': ({ kind, subject }, context) => go(context, VIEW_IDS.activity, { focusOn: { kind, subject } }),
  'open-symbol': openSymbol,
  'open-schedule': ({ id }, context) => go(context, VIEW_IDS.editSchedule, { focusOn: { id } }),
  'open-agent-setup': (_, context) => go(context, VIEW_IDS.agentSetup),
  'open-page': openPage,
  commit: ({ repoPath }, context) => go(context, VIEW_IDS.changes, { ...inFolder(repoPath), focusOn: { commit: '1' } }),
  'new-pull-request': ({ repoPath, service }, context) => go(context, service === 'gitlab' ? VIEW_IDS.mergeRequests : VIEW_IDS.pulls, { ...inFolder(repoPath), focusOn: { new: '1' } }),
  'new-session': (_, context) => go(context, VIEW_IDS.newSession),
  'pick-task': (_, context) => go(context, VIEW_IDS.tasks),
  'write-file': writeFile,
  // The activity is turned on in the project's settings, at its rows.
  'turn-on': ({ what }, context) => {
    if (what === 'activity') go(context, VIEW_IDS.settings, { focusOn: { row: 'activity' } });
    else go(context, { queue: VIEW_IDS.mergeQueue, factory: VIEW_IDS.factory }[what]);
  },
  'sign-in': ({ service }, context) => go(context, service === 'gitlab' ? VIEW_IDS.mergeRequests : VIEW_IDS.pulls),
};
