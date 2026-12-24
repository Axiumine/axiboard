// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sources.ts — what the widgets read: the main process reads each source once and every widget that needs it shares
// the answer. A task that brings a new source adds its entry to SourceData, with its type, its name in SOURCE_LABELS and
// its kind in SOURCE_KINDS.
//
// The design (section 7) names the sources in Italian; the code uses these names:
//
//   design           code                       design           code
//   albero           tree                       riavvio          restart
//   sessioni         sessions                   visite           visits
//   prsessioni       sessionPulls               processi         processes
//   attesa           waiting                    git              git
//   marchi           marks                      grafo            graph
//   plan             plan                       worktree         worktrees
//   later            later                      uniti            merged
//   modifiche        changes                    giorni           days
//   tasks            tasks                      activity         activity
//   schedules        schedules                  grafo codice     graphs
//   queue            queue                      architettura     architecture
//   factory          factory                    dati             space
//   setup            setup                      segni            signs
//   env              env                        prs              pulls
//   file             note, memoryFile, brief    miei             mine
//   recenti          recent                     sovrapposte      overlaps
//   aperti           pinned                     issue            issues, myIssues
//   lsp              lsp                        runs             runs
//   deploy           deployments                gitlab           gitlab
//   quota            quota
//
// Not in the design's list: added, folders, cost, planSessions, hg, health.
//
// Read again, by kind:
//   now:     plan, planSessions, waiting, sessions, note, tasks, schedules, processes, tree, sessionPulls, later, changes,
//            marks, visits, recent, added, pinned, memoryFile, brief, env, restart, lsp, setup, folders, queue, factory
//   heavy:   cost, signs, space, git, graph, worktrees, merged (10 minutes), days, hg, activity, graphs, architecture
//   network: pulls, mine, overlaps (5 minutes), issues, myIssues, runs, health, deployments, gitlab, quota
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { PullRequest } from '../remote/dto-review';
import type { ActivitySource } from './sources-activity';
import type {
  AddedSource, BriefSource, EnvSource, FoldersSource, LspSource, MemoryFileSource, PinnedSource, RecentSource, RestartSource, SetupSource, SpaceSource,
} from './sources-files';
import type { FactorySource } from './sources-factory';
import type {
  DeploymentsSource, GitLabSource, HealthSource, IssuesSource, MineSource, OverlapsSource, RunsSource,
} from './sources-forge';
import type { DaysSource, GitSource, GraphSource, HgSource, MergedSource, WorktreesSource } from './sources-git';
import type { ArchitectureSource, GraphsSource } from './sources-knowledge';
import type { PlanSessionsSource, PlanSource } from './sources-plan';
import type { CostSource, NoteSource, ProcessesSource, QuotaSource, SchedulesSource, TasksSource } from './sources-project';
import type { QueueSource } from './sources-queue';
import type {
  ChangesSource, LaterSource, MarksSource, SessionPullsSource, SessionsSource, SignsSource, TreeSource, VisitsSource, WaitingItem, WaitingSource,
} from './sources-sessions';
import type { RowButton } from './types';

/**
 * What a source answers. An error keeps the last value read, when there is one. `isEarlier` is put by the app that
 * keeps the answers: this one is from before it came back in sight, and is being read again.
 */
type SourceAnswer<T> =
  | { state: 'ready'; value: T; readAt: number; isEarlier?: true }
  | { state: 'off' | 'missing'; text: string; act?: RowButton }
  | { state: 'error'; message: string; last?: { value: T; readAt: number } };

/** A pull request of GitHub or a merge request of GitLab; a number that could not be read is null. */
type PullItem = {
  service: 'github' | 'gitlab';
  repoPath: string;
  number: number;
  title: string;
  author: string;
  draft: boolean;
  review: PullRequest['reviewDecision'];
  checks: PullRequest['checks'];
  additions: number | null;
  deletions: number | null;
  createdAt: string | null;
  updatedAt: string | null;
};

/**
 * What one repository gives to a source that reads several: each is read by itself, and one that fails keeps what it
 * gave before, with its time. repo-parts.ts puts them together.
 */
type RepoPart<T> = {
  /** The same for every checkout of the repository. */
  key: string;
  name: string;
  /**
   * `git` and `hg` for what is read on the computer. Null for a folder that could never be read, or on a server nobody can
   * tell to be GitLab's: nobody knows what is in it.
   */
  service: 'github' | 'gitlab' | 'git' | 'hg' | null;
  /** The folder it is read from; empty for a service nobody is signed in to, or a program that is missing, and that never gave anything: it is one part, with its name. */
  repoPath: string;
  /** The name of the remote it was read from, for one on a service; none when that cannot be told, and from a computer that does not tell it yet. */
  remote?: string;
  items: T[];
  /** How many there are, more than the items when they are too many to list. It says nothing while `readAt` is null. */
  total: number;
  /** Only a part of the repository was looked at: there may be more than the total. */
  isCut?: true;
  /** When these items were read; null when they never were. */
  readAt: number | null;
  /** Why the last try did not work, and until when when GitHub's limit of requests is why. The items are the earlier ones. */
  failed?: { message: string; until?: number };
};

/** The open pull requests and merge requests of every repository. */
type PullsSource = { parts: RepoPart<PullItem>[] };

interface SourceData {
  plan: PlanSource;
  planSessions: PlanSessionsSource;
  waiting: WaitingSource;
  sessions: SessionsSource;
  tree: TreeSource;
  sessionPulls: SessionPullsSource;
  later: LaterSource;
  changes: ChangesSource;
  marks: MarksSource;
  visits: VisitsSource;
  recent: RecentSource;
  added: AddedSource;
  pinned: PinnedSource;
  memoryFile: MemoryFileSource;
  brief: BriefSource;
  env: EnvSource;
  restart: RestartSource;
  lsp: LspSource;
  setup: SetupSource;
  folders: FoldersSource;
  queue: QueueSource;
  factory: FactorySource;
  signs: SignsSource;
  space: SpaceSource;
  git: GitSource;
  graph: GraphSource;
  worktrees: WorktreesSource;
  merged: MergedSource;
  days: DaysSource;
  hg: HgSource;
  pulls: PullsSource;
  mine: MineSource;
  overlaps: OverlapsSource;
  issues: IssuesSource;
  myIssues: IssuesSource;
  runs: RunsSource;
  health: HealthSource;
  deployments: DeploymentsSource;
  gitlab: GitLabSource;
  note: NoteSource;
  tasks: TasksSource;
  schedules: SchedulesSource;
  processes: ProcessesSource;
  cost: CostSource;
  quota: QuotaSource;
  activity: ActivitySource;
  graphs: GraphsSource;
  architecture: ArchitectureSource;
}

type SourceName = keyof SourceData;

/** How a text on screen names each source: "Could not read the pull requests". */
const SOURCE_LABELS: Readonly<Record<SourceName, string>> = {
  plan: 'the plan',
  planSessions: 'the sessions of the plan',
  waiting: 'what waits for you',
  sessions: 'the sessions',
  tree: 'the list of the sessions',
  sessionPulls: 'the pull requests of the sessions',
  later: 'the sessions set aside',
  changes: 'what the sessions changed',
  marks: 'what is new to read',
  visits: 'the last visit',
  recent: 'the latest files',
  added: 'the added files',
  pinned: 'the pinned files',
  memoryFile: 'the memory of the project',
  brief: 'the brief',
  env: 'the local.sh of the folders',
  restart: 'the sessions to restart',
  lsp: 'the language servers',
  setup: "the changes to the agents' setup",
  folders: 'the attached folders',
  queue: 'the merge queue',
  factory: 'the factory',
  signs: 'what the sessions are doing',
  space: 'the room in the database',
  git: 'the repositories',
  graph: 'the commits',
  worktrees: 'the worktrees',
  merged: 'the merged worktrees',
  days: 'the days of the commits',
  hg: 'the Mercurial repositories',
  pulls: 'the pull requests',
  mine: 'your pull requests',
  overlaps: 'the files of the pull requests',
  issues: 'the issues',
  myIssues: 'your issues',
  runs: 'the runs',
  health: 'the runs of the default branch',
  deployments: 'the deployments',
  gitlab: 'the merge requests',
  note: 'the note',
  tasks: 'the tasks',
  schedules: 'the schedules',
  processes: 'the memory and the CPU',
  cost: 'the costs',
  quota: 'the plan usage',
  activity: 'the activity',
  graphs: 'the code graphs',
  architecture: 'what is in the code graphs',
};

/** What reading it takes, which says when it is read again: a moment, a while on this computer, or an answer from the network. */
type SourceKind = 'now' | 'heavy' | 'network';

const SOURCE_KINDS = {
  plan: 'now',
  planSessions: 'now',
  waiting: 'now',
  sessions: 'now',
  note: 'now',
  tasks: 'now',
  schedules: 'now',
  processes: 'now',
  cost: 'heavy',
  tree: 'now',
  sessionPulls: 'now',
  later: 'now',
  changes: 'now',
  marks: 'now',
  visits: 'now',
  recent: 'now',
  added: 'now',
  pinned: 'now',
  memoryFile: 'now',
  brief: 'now',
  env: 'now',
  restart: 'now',
  lsp: 'now',
  setup: 'now',
  folders: 'now',
  queue: 'now',
  factory: 'now',
  signs: 'heavy',
  space: 'heavy',
  git: 'heavy',
  graph: 'heavy',
  worktrees: 'heavy',
  merged: 'heavy',
  days: 'heavy',
  hg: 'heavy',
  activity: 'heavy',
  graphs: 'heavy',
  architecture: 'heavy',
  pulls: 'network',
  mine: 'network',
  overlaps: 'network',
  issues: 'network',
  myIssues: 'network',
  runs: 'network',
  health: 'network',
  deployments: 'network',
  gitlab: 'network',
  quota: 'network',
} as const satisfies Readonly<Record<SourceName, SourceKind>>;

/**
 * The sources of repositories the computer keeps an eye on, while somebody asks for them: it stops 2 minutes after the last
 * time. So an app with their widgets on screen asks for them every minute, and is given what is known when nothing changed.
 */
const WATCHED_SOURCES: ReadonlySet<SourceName> = new Set(['git', 'graph', 'worktrees', 'merged', 'days', 'hg']);

const MINUTE_MS = 60_000;

/** The sources of files: no event says that something outside the app wrote one. */
const FILE_PACES = {
  recent: MINUTE_MS, added: MINUTE_MS, pinned: MINUTE_MS, memoryFile: MINUTE_MS, brief: MINUTE_MS, env: MINUTE_MS, restart: MINUTE_MS, setup: MINUTE_MS, folders: MINUTE_MS,
};

/** How often these are read again while a widget on screen needs them, in ms: no event says that they changed, or too many do. */
const SOURCE_PACES: { readonly [S in SourceName]?: number } = {
  ...FILE_PACES,
  // As often as the status bar, whose reading it is.
  processes: 15_000,
  // While a session works it grows every few seconds, by a few cents.
  cost: MINUTE_MS,
  // The time of a run goes by, and a run that is skipped tells nobody.
  schedules: MINUTE_MS,
  // What was measured holds for ten minutes, and to ask for it costs nothing; a failure is tried again after a minute.
  space: MINUTE_MS,
};
const NETWORK_PACE_MS = 5 * MINUTE_MS;

/** How often a source is read again while a widget on screen needs it; Infinity for one that is read when it changes. */
function paceOf(name: SourceName): number {
  if (WATCHED_SOURCES.has(name)) return MINUTE_MS;
  return SOURCE_PACES[name] ?? (SOURCE_KINDS[name] === 'network' ? NETWORK_PACE_MS : Infinity);
}

/** How long the computer gives a source to be read, from its turn on, and how many heavy ones it reads at a time for a project. */
const READ_LIMIT_MS: Readonly<Record<SourceKind, number>> = { now: 15_000, heavy: 60_000, network: 60_000 };
const HEAVY_AT_ONCE = 2;
/** More heavy sources than there are: a phone may be older than the computer it asks, which then has some it does not know. */
const MOST_HEAVY = 16;

/**
 * The longest a source can take to be answered. It may have to wait for the end of a read that began before a change, and
 * then for its turn, after all the other heavy ones. Who asks from another device gives up after this, never before.
 */
function longestAnswerMs(kind: SourceKind): number {
  const turns = kind === 'heavy' ? Math.ceil(MOST_HEAVY / HEAVY_AT_ONCE) : 1;
  return (1 + turns) * READ_LIMIT_MS[kind];
}

export type { PullItem, PullsSource, RepoPart, SessionsSource, SourceAnswer, SourceData, SourceKind, SourceName, WaitingItem, WaitingSource };
export { HEAVY_AT_ONCE, longestAnswerMs, paceOf, READ_LIMIT_MS, SOURCE_KINDS, SOURCE_LABELS, WATCHED_SOURCES };
