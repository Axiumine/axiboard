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
// Not in the design's list: folders, cost.
//
// Read again, by kind:
//   now:     plan, waiting, sessions, note, tasks, schedules, processes, tree, sessionPulls, later, changes, marks,
//            visits, recent, pinned, memoryFile, brief, env, restart, lsp, setup, folders, queue, factory
//   heavy:   cost, signs, space, git, graph, worktrees, merged (10 minutes), days, activity, graphs, architecture
//   network: pulls, mine, overlaps (5 minutes), issues, myIssues, runs, deployments, gitlab, quota
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Confirmation, LiveState, ProjectPlan, Session } from '../remote/dto';
import type { PullRequest } from '../remote/dto-review';
import type { CostSource, NoteSource, ProcessesSource, QuotaSource, SchedulesSource, TasksSource } from './sources-project';
import type { RowButton } from './types';

/**
 * What a source answers. An error keeps the last value read, when there is one. `isEarlier` is put by the app that
 * keeps the answers: this one is from before it came back in sight, and is being read again.
 */
type SourceAnswer<T> =
  | { state: 'ready'; value: T; readAt: number; isEarlier?: true }
  | { state: 'off' | 'missing'; text: string; act?: RowButton }
  | { state: 'error'; message: string; last?: { value: T; readAt: number } };

/** The sessions of the project, each with its terminal when it has one. */
type SessionsSource = { sessions: { session: Session; live: LiveState | null }[] };

/**
 * What a session waits for: `permission` and `plan` when its CLI says that much, `attention` when it says only that it
 * waits, or asks something whose text is not known.
 */
type WaitingFor =
  /** A question of Axiboard's own, to answer with yes or no. */
  | { kind: 'confirmation'; confirmation: Confirmation }
  /** A question of the agent's. `text` is null where it cannot be shown; `more` is how many come with it. */
  | { kind: 'question'; callId: string; text: string | null; more: number }
  /** A change to a file the agent wants reviewed; `file` is null when it did not say which. */
  | { kind: 'diff'; diffId: string; file: string | null }
  | { kind: 'permission' | 'plan' | 'attention' };

/** `session` is the title of the session, empty when it has none; `askedAt` is left out while it is not known. */
type WaitingItem = { sessionId: string; session: string; askedAt?: number } & WaitingFor;

/** What the sessions of the project wait for the user to answer. */
type WaitingSource = { items: WaitingItem[] };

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
  /** Null for a folder that could never be read, or on a server nobody can tell to be GitLab's: nobody knows what is in it. */
  service: 'github' | 'gitlab' | null;
  /** The folder it is read from; empty for a service nobody is signed in to and that never gave anything: it is one part, with its name. */
  repoPath: string;
  items: T[];
  /** How many there are, more than the items when they are too many to list. It says nothing while `readAt` is null. */
  total: number;
  /** When these items were read; null when they never were. */
  readAt: number | null;
  /** Why the last try did not work, and until when when GitHub's limit of requests is why. The items are the earlier ones. */
  failed?: { message: string; until?: number };
};

/** The open pull requests and merge requests of every repository. */
type PullsSource = { parts: RepoPart<PullItem>[] };

interface SourceData {
  plan: ProjectPlan;
  waiting: WaitingSource;
  sessions: SessionsSource;
  pulls: PullsSource;
  note: NoteSource;
  tasks: TasksSource;
  schedules: SchedulesSource;
  processes: ProcessesSource;
  cost: CostSource;
  quota: QuotaSource;
}

type SourceName = keyof SourceData;

/** How a text on screen names each source: "Could not read the pull requests". */
const SOURCE_LABELS: Readonly<Record<SourceName, string>> = {
  plan: 'the plan',
  waiting: 'what waits for you',
  sessions: 'the sessions',
  pulls: 'the pull requests',
  note: 'the note',
  tasks: 'the tasks',
  schedules: 'the schedules',
  processes: 'the memory and the CPU',
  cost: 'the costs',
  quota: 'the plan usage',
};

/** What reading it takes, which says when it is read again: a moment, a while on this computer, or an answer from the network. */
type SourceKind = 'now' | 'heavy' | 'network';

const SOURCE_KINDS = {
  plan: 'now',
  waiting: 'now',
  sessions: 'now',
  note: 'now',
  tasks: 'now',
  schedules: 'now',
  processes: 'now',
  cost: 'heavy',
  pulls: 'network',
  quota: 'network',
} as const satisfies Readonly<Record<SourceName, SourceKind>>;

/** How often these are read again while a widget on screen needs them, in ms: no event says that they changed, or too many do. */
const SOURCE_PACES: { readonly [S in SourceName]?: number } = {
  // As often as the status bar, whose reading it is.
  processes: 15_000,
  // While a session works it grows every few seconds, by a few cents.
  cost: 60_000,
  // The time of a run goes by, and a run that is skipped tells nobody.
  schedules: 60_000,
};
const NETWORK_PACE_MS = 5 * 60_000;

/** How often a source is read again while a widget on screen needs it; Infinity for one that is read when it changes. */
const paceOf = (name: SourceName): number => SOURCE_PACES[name] ?? (SOURCE_KINDS[name] === 'network' ? NETWORK_PACE_MS : Infinity);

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
export { HEAVY_AT_ONCE, longestAnswerMs, paceOf, READ_LIMIT_MS, SOURCE_KINDS, SOURCE_LABELS };
