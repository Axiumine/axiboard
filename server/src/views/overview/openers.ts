// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the widgets that open something: each goes to the view of its area, with what it is to show first.
import type { Action, ProjectTabKey } from '@axiboard/shared/overview/types';
import type { ViewTarget } from '../../ui/contract';
import type { Shell } from '../../ui/hooks';
import { VIEW_IDS } from '../links';

export type ActionMap = { [O in Action['op']]: Extract<Action, { op: O }> };
export type OpenOp = Extract<keyof ActionMap, `open-${string}` | 'commit' | 'new-pull-request' | 'new-session' | 'pick-task' | 'write-file' | 'turn-on' | 'sign-in'>;

export interface OpenContext {
  readonly shell: Shell;
  readonly projectId: string;
  /** Where 'open-session' goes: the conversation, unless the asker leads to the terminal, as "Needs you" does. */
  readonly sessionView?: string | undefined;
}

type Openers = { [K in OpenOp]: (action: ActionMap[K], context: OpenContext) => void };

function go({ shell, projectId }: OpenContext, viewId: string, { focusOn, ...target }: Omit<ViewTarget, 'projectId'> = {}): void {
  shell.navigation.open(viewId, { projectId, ...target, ...(focusOn ? { focusOn } : {}) });
}

const inFolder = (folder: string | undefined): Pick<ViewTarget, 'folder'> => (folder ? { folder } : {});

const TABS: Partial<Record<ProjectTabKey, string>> = {
  session: VIEW_IDS.sessions,
  plan: VIEW_IDS.plan,
  todos: VIEW_IDS.todos,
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
  'open-file': ({ path }, context) => go(context, VIEW_IDS.file, { focusOn: { path } }),
  // A terminal has no browser of its own: the address is shown to be copied or clicked.
  'open-url': ({ url }, { shell }) => shell.dialogs.notice(url),
  'open-pull-request': ({ repoPath, number }, context) => go(context, VIEW_IDS.pulls, { folder: repoPath, focusOn: { number: String(number) } }),
  'open-merge-request': ({ repoPath, iid }, context) => go(context, VIEW_IDS.mergeRequests, { folder: repoPath, focusOn: { iid: String(iid) } }),
  'open-issue': ({ repoPath, number, service }, context) => go(context, service === 'gitlab' ? VIEW_IDS.gitlabIssues : VIEW_IDS.issues, { folder: repoPath, focusOn: { number: String(number) } }),
  'open-run': ({ repoPath, runId, service }, context) => (service === 'gitlab' ? go(context, VIEW_IDS.pipelines, { folder: repoPath, focusOn: { pipeline: String(runId) } }) : go(context, VIEW_IDS.actions, { folder: repoPath, focusOn: { run: String(runId) } })),
  'open-deployments': ({ repoPath }, context) => go(context, VIEW_IDS.actions, { folder: repoPath, focusOn: { page: 'deployments' } }),
  'open-job': ({ jobId, at }, context) => go(context, VIEW_IDS.factory, { focusOn: at ? { jobId, at } : { jobId } }),
  'open-signal': ({ kind, subject }, context) => go(context, VIEW_IDS.activity, { focusOn: { kind, subject } }),
  'open-symbol': ({ folder, name }, context) => go(context, VIEW_IDS.symbol, { folder, focusOn: { name } }),
  'open-schedule': ({ id }, context) => go(context, VIEW_IDS.editSchedule, { focusOn: { id } }),
  'open-agent-setup': (_, context) => go(context, VIEW_IDS.agentSetup),
  'open-page': openPage,
  commit: ({ repoPath }, context) => go(context, VIEW_IDS.changes, { ...inFolder(repoPath), focusOn: { commit: '1' } }),
  'new-pull-request': ({ repoPath, service }, context) => go(context, service === 'gitlab' ? VIEW_IDS.mergeRequests : VIEW_IDS.pulls, { ...inFolder(repoPath), focusOn: { new: '1' } }),
  'new-session': (_, context) => go(context, VIEW_IDS.newSession),
  'pick-task': (_, context) => go(context, VIEW_IDS.tasks),
  'write-file': ({ name }, context) => go(context, VIEW_IDS.file, { focusOn: { path: name, create: '1' } }),
  'turn-on': ({ what }, context) => go(context, { queue: VIEW_IDS.mergeQueue, factory: VIEW_IDS.factory, activity: VIEW_IDS.activity }[what]),
  'sign-in': ({ service }, context) => go(context, service === 'gitlab' ? VIEW_IDS.mergeRequests : VIEW_IDS.pulls),
};
