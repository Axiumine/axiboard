// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sources.ts — what the widgets read: the main process reads each source once and every widget that needs it shares
// the answer. A task that brings a new source adds its entry to SourceData, with its type, and its name in SOURCE_LABELS.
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
import type { OpenQuestionDto } from '../remote/dto-session-extras';
import type { RowButton } from './types';

/** What a source answers. An error keeps the last value read, when there is one. */
type SourceAnswer<T> =
  | { state: 'ready'; value: T; readAt: number }
  | { state: 'off' | 'missing'; text: string; act?: RowButton }
  | { state: 'error'; message: string; last?: { value: T; readAt: number } };

/** The sessions of the project, each with its terminal when it has one. */
type SessionsSource = { sessions: { session: Session; live: LiveState | null }[] };

/** What the sessions of the project wait for the user to answer. */
type WaitingSource = { confirmations: Confirmation[]; questions: OpenQuestionDto[] };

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

/** The open ones of every repository; `failed` names the repositories that could not be read. */
type PullsSource = { items: PullItem[]; failed: string[] };

interface SourceData {
  plan: ProjectPlan;
  waiting: WaitingSource;
  sessions: SessionsSource;
  pulls: PullsSource;
}

type SourceName = keyof SourceData;

/** How a text on screen names each source: "Could not read the pull requests". */
const SOURCE_LABELS: Readonly<Record<SourceName, string>> = {
  plan: 'the plan',
  waiting: 'what waits for you',
  sessions: 'the sessions',
  pulls: 'the pull requests',
};

export type { PullItem, PullsSource, SessionsSource, SourceAnswer, SourceData, SourceName, WaitingSource };
export { SOURCE_LABELS };
