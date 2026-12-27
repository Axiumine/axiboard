// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// catalog.ts — the widgets a project's Overview can be made of, and the layouts to start from.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { CatalogEntry, OverviewLayout, Placed, ProjectTabKey } from './types';

/** Every widget, tab by tab, in the order of the catalogue. */
const WIDGET_IDS = [
  'needs',
  'kpi',
  'since',
  'actions',
  'note',
  'tasks',
  'schedules',
  'quota',
  'memory',
  'tracks',
  'working',
  'waiting',
  'nextstep',
  'recent',
  'unread',
  'quiet',
  'context',
  'later',
  'squads',
  'changed',
  'plan',
  'phase',
  'phases',
  'plansessions',
  'plandone',
  'todos',
  'quicktodo',
  'todotrend',
  'recentfiles',
  'added',
  'memorymd',
  'pinned',
  'brief',
  'repos',
  'changes',
  'graph',
  'worktrees',
  'cleanup',
  'prs',
  'myreviews',
  'overlap',
  'issues',
  'myissues',
  'runs',
  'cihealth',
  'deploys',
  'gitlab',
  'heat',
  'hg',
  'queue',
  'rejected',
  'landed',
  'factory',
  'board',
  'fneeds',
  'fjobs',
  'fmode',
  'freport',
  'totals',
  'costweek',
  'costmodel',
  'costly',
  'signals',
  'tools',
  'commands',
  'reviews',
  'kgraph',
  'hotspots',
  'langs',
  'coverage',
  'preload',
  'stale',
  'lsp',
  'folders',
  'setup',
  'space',
] as const;

type WidgetId = (typeof WIDGET_IDS)[number];

/** Tab, title, what it shows, width and height. */
type Line = readonly [ProjectTabKey, string, string, number, number];

const MIN_WIDTH = 3;
/** The smallest height, and that of the widgets that are one line of text. */
const MIN_HEIGHT = 3;
const LOWER: Partial<Record<WidgetId, number>> = { factory: 2 };

function entryOf<Id extends WidgetId>(id: Id, [tab, title, about, w, h]: Line): CatalogEntry<Id> {
  return { id, tab, title, about, size: { w, h }, min: { w: MIN_WIDTH, h: LOWER[id] ?? MIN_HEIGHT } };
}

const CATALOG: Readonly<Record<WidgetId, CatalogEntry<WidgetId>>> = {
  needs: entryOf('needs', ['overview', 'Needs you', 'Everything that waits for you, from every tab, in one list.', 8, 8]),
  kpi: entryOf('kpi', ['overview', 'At a glance', 'The key numbers of the project in one row.', 12, 3]),
  since: entryOf('since', ['overview', 'Since you left', 'What happened since you last opened the project.', 6, 6]),
  actions: entryOf('actions', ['overview', 'Quick actions', 'The commands you use most, without looking for them.', 4, 3]),
  note: entryOf('note', ['overview', 'Note', 'The text of note.md, your notes pad.', 4, 5]),
  tasks: entryOf('tasks', ['overview', 'Tasks', 'The tasks of .vscode/tasks.json: what runs and how the last run ended, with restart and stop.', 4, 4]),
  schedules: entryOf('schedules', ['overview', 'Schedules', 'The next scheduled sessions, and when the last one ran or why it was skipped.', 4, 4]),
  quota: entryOf('quota', ['overview', 'Plan usage', "What is left of the Claude and Codex quotas of the project's account.", 4, 4]),
  memory: entryOf('memory', ['overview', 'Memory and CPU', "The RAM and CPU used by this project's sessions.", 4, 4]),

  tracks: entryOf('tracks', ['session', 'Tracks', 'One card per track with its latest sessions.', 8, 10]),
  working: entryOf('working', ['session', 'Working now', 'The sessions at work now, and what they are doing.', 6, 4]),
  waiting: entryOf('waiting', ['session', 'Waiting for you', 'Only the sessions that asked you something, with the question.', 6, 4]),
  nextstep: entryOf('nextstep', ['session', 'Sessions by next step', 'How many sessions wait for you, are working, are in review or are idle.', 6, 3]),
  recent: entryOf('recent', ['session', 'Recent sessions', 'The latest sessions of the whole project, not split by track.', 6, 6]),
  unread: entryOf('unread', ['session', 'Finished, not read', 'The sessions that finished and that you have not opened yet.', 4, 4]),
  quiet: entryOf('quiet', ['session', 'Quiet sessions', 'At work but with no output for a while: they may be stuck.', 4, 3]),
  context: entryOf('context', ['session', 'Context in use', 'How full the context of each open session is.', 4, 5]),
  later: entryOf('later', ['session', 'Later', 'The sessions set aside, with when they come back and why.', 4, 4]),
  squads: entryOf('squads', ['session', 'Squads', 'The sessions started by other sessions, as a tree.', 4, 5]),
  changed: entryOf('changed', ['session', 'Changed by sessions', 'What sessions changed in Axiboard, with Undo.', 4, 4]),

  plan: entryOf('plan', ['plan', 'Plan', 'The progress bar and the next phase.', 4, 3]),
  phase: entryOf('phase', ['plan', 'Current phase', 'The phase in progress, with its items to tick.', 4, 6]),
  phases: entryOf('phases', ['plan', 'All phases', 'Every phase in a row: done, active, to do.', 6, 4]),
  plansessions: entryOf('plansessions', ['plan', 'Who is on the plan', 'Which session works on which item of the plan.', 4, 4]),
  plandone: entryOf('plandone', ['plan', 'Finished lately', 'The last items and phases closed, with the session that did them.', 4, 4]),

  todos: entryOf('todos', ['todos', 'Todos', 'The open todos, to tick, add or start.', 4, 8]),
  quicktodo: entryOf('quicktodo', ['todos', 'Add a todo', 'Just the field to write one down on the fly.', 4, 3]),
  todotrend: entryOf('todotrend', ['todos', 'Todos over time', 'Opened and closed by week: is the list growing or shrinking?', 4, 5]),

  recentfiles: entryOf('recentfiles', ['files', 'Recent Files', "The latest files that arrived in the project's folder.", 4, 6]),
  added: entryOf('added', ['files', 'Added Files', 'Drop a file here and it goes into the project.', 4, 5]),
  memorymd: entryOf('memorymd', ['files', 'Memory', 'The latest decisions written in memory.md.', 4, 5]),
  pinned: entryOf('pinned', ['files', 'Pinned files', 'The files you pinned, one click away.', 4, 4]),
  brief: entryOf('brief', ['files', 'Brief', 'The first lines of the brief every agent reads.', 4, 4]),

  repos: entryOf('repos', ['git', 'Repositories', 'For each folder: branch, changes, ahead and behind.', 6, 3]),
  changes: entryOf('changes', ['git', 'Uncommitted changes', 'The files changed and not yet in a commit.', 4, 6]),
  graph: entryOf('graph', ['git', 'Latest commits', 'The commit graph, in small.', 6, 7]),
  worktrees: entryOf('worktrees', ['git', 'Worktrees', 'The worktrees with their branch, changes and the session working there.', 6, 5]),
  cleanup: entryOf('cleanup', ['git', 'To clean up', 'Worktrees whose branch is merged, which you can remove.', 4, 3]),
  prs: entryOf('prs', ['git', 'Pull requests', 'The open pull requests with their reviews and checks.', 6, 5]),
  myreviews: entryOf('myreviews', ['git', 'Waiting for my review', 'Only the pull requests that wait for your review.', 4, 3]),
  overlap: entryOf('overlap', ['git', 'Overlapping pull requests', 'Pull requests that touch the same files: they may conflict.', 4, 3]),
  issues: entryOf('issues', ['git', 'Issues', 'The most recent open issues with their labels and comments.', 6, 5]),
  myissues: entryOf('myissues', ['git', 'Assigned to me', 'Only the issues assigned to you.', 4, 4]),
  runs: entryOf('runs', ['git', 'Actions', 'The latest workflow runs: passed, failed, running.', 6, 5]),
  cihealth: entryOf('cihealth', ['git', 'CI health', 'The last 20 runs of the default branch in a strip, with the average duration.', 4, 4]),
  deploys: entryOf('deploys', ['git', 'Deployments', 'What is live in each environment and what waits for a yes.', 4, 4]),
  gitlab: entryOf('gitlab', ['git', 'GitLab', 'Merge requests and pipelines of the repositories on GitLab.', 6, 4]),
  heat: entryOf('heat', ['git', 'Commits by day', 'How much work was done, day by day.', 6, 4]),

  hg: entryOf('hg', ['hg', 'Mercurial', 'Branch, changes and latest changesets of the Mercurial repositories.', 4, 4]),

  queue: entryOf('queue', ['queue', 'Merge queue', 'The state of the queue: being checked, waiting, rejected, landed.', 6, 4]),
  rejected: entryOf('rejected', ['queue', 'Rejected commits', 'The commits the queue rejected, with Retry and Fixer.', 6, 3]),
  landed: entryOf('landed', ['queue', 'Landed lately', 'The last commits that landed on the main branch.', 4, 4]),

  factory: entryOf('factory', ['factory', 'Factory', 'How many jobs wait for you and how many pull requests are ready.', 4, 2]),
  board: entryOf('board', ['factory', 'Factory board', 'The board in small: how many jobs in each column.', 8, 5]),
  fneeds: entryOf('fneeds', ['factory', 'Factory needs you', "The factory's questions, specs to approve and pull requests to merge.", 6, 5]),
  fjobs: entryOf('fjobs', ['factory', 'Jobs running', 'The jobs in progress with their stage, duration and cost.', 6, 4]),
  fmode: entryOf('fmode', ['factory', 'Factory mode', "Autonomy level, today's spending and pause.", 4, 4]),
  freport: entryOf('freport', ['factory', 'While you were away', 'What the factory did since you last looked at its tab.', 4, 4]),

  totals: entryOf('totals', ['activity', 'Activity', 'Sessions, actions, errors and subagents of the period.', 6, 3]),
  costweek: entryOf('costweek', ['activity', 'Cost by week', 'The cost of each week, at API prices.', 6, 6]),
  costmodel: entryOf('costmodel', ['activity', 'Cost by model', 'The cost of each model, most expensive first.', 4, 4]),
  costly: entryOf('costly', ['activity', 'Most expensive sessions', 'The sessions with the highest cost.', 4, 5]),
  signals: entryOf('signals', ['activity', 'Signals', 'What repeats or fails often, counted from the actions.', 6, 5]),
  tools: entryOf('tools', ['activity', 'Tools', 'The most used tools and how many errors they give.', 4, 5]),
  commands: entryOf('commands', ['activity', 'Commands', 'The commands agents run most often.', 4, 5]),
  reviews: entryOf('reviews', ['activity', 'Reviews of the harness', 'The last review of the sessions and the todos it proposed.', 4, 5]),

  kgraph: entryOf('kgraph', ['knowledge', 'Code graph', 'The code graph of each folder and whether it is up to date.', 4, 4]),
  hotspots: entryOf('hotspots', ['knowledge', 'Most called code', 'The most called functions: a change to them reaches far.', 4, 5]),
  langs: entryOf('langs', ['knowledge', 'Languages', 'The files by language.', 4, 5]),
  coverage: entryOf('coverage', ['knowledge', 'Left out of the graph', 'Files the graph did not read or read only in part.', 4, 3]),

  preload: entryOf('preload', ['env', 'Preload', 'Which local.sh files there are: never their values, only that they exist.', 4, 4]),
  stale: entryOf('stale', ['env', 'Sessions to restart', 'The sessions started before the last change to local.sh.', 4, 4]),
  lsp: entryOf('lsp', ['env', 'Language servers', "The project's language servers: on, off or not installed.", 4, 4]),

  folders: entryOf('folders', ['settings', 'Attached Folders', 'The attached folders, with how the project works in each.', 4, 4]),
  setup: entryOf('setup', ['settings', 'Agent setup changed', 'Hooks, permissions or MCP servers changed since you last looked: check before trusting them.', 4, 3]),
  space: entryOf('space', ['settings', 'Data of the project', "How many of the project's actions and sessions in the database are older than 90 days.", 4, 3]),
} satisfies { [Id in WidgetId]: CatalogEntry<Id> };

const at = (id: WidgetId, [x, y]: [number, number], [w, h]: [number, number]): Placed => ({ id, x, y, w, h });

/** What a project shows until someone composes its Overview. */
const DEFAULT_LAYOUT: OverviewLayout = {
  version: 1,
  items: [
    at('kpi', [0, 0], [8, 3]),
    at('quota', [8, 0], [4, 4]),
    at('nextstep', [0, 3], [8, 3]),
    at('phase', [8, 4], [4, 6]),
    at('needs', [0, 6], [4, 8]),
    at('waiting', [4, 6], [4, 8]),
    at('todos', [8, 10], [4, 6]),
    at('working', [0, 14], [4, 4]),
    at('stale', [4, 14], [4, 4]),
    at('tasks', [8, 16], [4, 5]),
    at('prs', [0, 18], [4, 5]),
    at('recentfiles', [4, 18], [4, 5]),
    at('schedules', [8, 21], [4, 4]),
    at('board', [0, 23], [8, 5]),
    at('setup', [8, 25], [4, 3]),
    at('fneeds', [0, 28], [4, 5]),
    at('freport', [4, 28], [4, 5]),
    at('reviews', [8, 28], [4, 5]),
  ],
};

/** The Overview there was before the widgets. */
const BEFORE_LAYOUT: OverviewLayout = {
  version: 1,
  items: [at('tracks', [0, 0], [8, 10]), at('plan', [8, 0], [4, 3]), at('todos', [8, 3], [4, 8]), at('factory', [8, 11], [4, 2]), at('recentfiles', [8, 13], [4, 6]), at('folders', [8, 19], [4, 4]), at('kgraph', [8, 23], [4, 4]), at('added', [8, 27], [4, 5])],
};

const EMPTY_LAYOUT: OverviewLayout = { version: 1, items: [] };

export type { WidgetId };
export { WIDGET_IDS, CATALOG, DEFAULT_LAYOUT, BEFORE_LAYOUT, EMPTY_LAYOUT };
