// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The views of other areas that the Overview, the Activity and the Usage open, by their id.

export const VIEW_IDS = {
  newSession: 'sessions.new',
  sessions: 'sessions.project',
  /** A session's conversation. */
  session: 'sessions.chat',
  confirmations: 'alerts.needs',
  changedBySessions: 'alerts.changes',
  plan: 'plan.plan',
  todos: 'plan.todos',
  changes: 'git.changes',
  graph: 'git.graph',
  worktrees: 'worktrees.list',
  pulls: 'github.pulls',
  issues: 'github.issues',
  actions: 'github.actions',
  mergeRequests: 'gitlab.mrs',
  gitlabIssues: 'gitlab.issues',
  pipelines: 'gitlab.pipelines',
  mergeQueue: 'merge-queue.queue',
  file: 'files.editor',
  tasks: 'tasks.list',
  taskLog: 'tasks.log',
  schedules: 'schedules.project',
  editSchedule: 'schedules.edit-project',
  env: 'files.env',
  agentSetup: 'agent-setup.review',
  knowledge: 'knowledge.graph',
  symbol: 'knowledge.symbol',
  processes: 'processes.processes',
  /** The app's settings: a project's folder settings need a folder. */
  settings: 'settings.settings',
  folderSettings: 'settings.folder',
  factory: 'factory.main',
  activity: 'activity.main',
  usage: 'usage.main',
} as const;
