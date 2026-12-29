// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The views of other areas that the Overview, the Activity and the Usage open, by their id.

export const VIEW_IDS = {
  newSession: 'sessions.new',
  sessions: 'sessions.list',
  session: 'terminal.session',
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
  agentSetup: 'agent-setup.changes',
  knowledge: 'knowledge.symbols',
  processes: 'processes.list',
  settings: 'settings.project',
  factory: 'factory.main',
  activity: 'activity.main',
  usage: 'usage.main',
} as const;
