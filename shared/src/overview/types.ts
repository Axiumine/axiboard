// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// types.ts — what the widgets of a project's Overview are made of: where each one sits in the grid, the few shapes
// every app draws, and the actions they ask the app for.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { SignalKind } from '../activity-types';
import type { AskPlace } from '../factory-job-actions';
import type { NextStepKey } from '../session-next-step';
import type { Vcs } from '../vcs-id';
import type { SourceName } from './sources';
import type { ChangedFile } from './sources-git';

/** A widget in the grid of 12 columns: `x` and `w` in columns, `y` and `h` in rows. */
interface Placed {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface OverviewLayout {
  version: 1;
  items: Placed[];
}

/** A tab of a project, by the key the apps already use. */
type ProjectTabKey = 'overview' | 'session' | 'workboard' | 'plan' | 'todos' | 'files' | 'git' | 'hg' | 'queue' | 'factory' | 'activity' | 'knowledge' | 'env' | 'settings';

/** What the catalogue says of a widget, before it reads anything. */
interface CatalogEntry<Id extends string = string> {
  id: Id;
  /** The tab it comes from. */
  tab: ProjectTabKey;
  title: string;
  about: string;
  /** The size it is added with. */
  size: { w: number; h: number };
  /** The smallest it can be resized to. */
  min: { w: number; h: number };
}

/** An icon by name: each app has its own figure for it. */
type IconName = 'session' | 'question' | 'check' | 'cross' | 'clock' | 'play' | 'pause' | 'branch' | 'pull' | 'merge' | 'issue' | 'file' | 'folder' | 'commit' | 'tree' | 'job' | 'money' | 'tool' | 'server' | 'shield' | 'graph' | 'phase' | 'todo' | 'note' | 'dot' | 'github' | 'gitlab';

type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'busy' | 'info';

/** What a row, a button, a figure or a bar asks the app to do. */
type Action =
  /** `view` and `repoPath` are for the tabs that have views of repositories, Git's and Mercurial's; on Files, Node Knowledge and Preload `repoPath` is the folder of the project to show. */
  | { op: 'open-tab'; tab: ProjectTabKey; view?: string; repoPath?: string }
  | { op: 'open-commit'; vcs: Vcs; repoPath: string; hash: string }
  /** What is not committed in a repository, or in the one the tab has open; with `file`, on what changed in it. */
  | { op: 'open-changes'; vcs: Vcs; repoPath?: string; file?: Pick<ChangedFile, 'path' | 'oldPath' | 'code' | 'kind' | 'side'> }
  /** The list of the worktrees of a repository whose branch is merged, to remove some; `mainPath` is its main worktree. */
  | { op: 'open-merged'; repoPath: string; mainPath: string }
  /** With `title`, one the app may have no more in its lists, such as one put in the archive: then its conversation opens, under that name. */
  | { op: 'open-session'; id: string; title?: string }
  /** The list of the project's sessions; with `step`, by what comes next for them and on that group. `withClosed`: those that do not run too. */
  | { op: 'open-sessions'; step?: NextStepKey; withClosed?: boolean }
  | { op: 'open-file'; path: string }
  | { op: 'open-url'; url: string }
  /** `url` is its page on GitHub, for one that was merged: the desktop's Git tab has the open ones only, and that is opened there. */
  | { op: 'open-pull-request'; repoPath: string; number: number; url?: string }
  /** `isMerged`: that it is not open any more is no news. */
  | { op: 'open-merge-request'; repoPath: string; iid: number; isMerged?: true }
  /** Those of GitHub, or with `service` of GitLab, whose runs are its pipelines. */
  | { op: 'open-issue'; repoPath: string; number: number; service?: 'gitlab' }
  | { op: 'open-run'; repoPath: string; runId: number; service?: 'gitlab' }
  /** The deployments of a repository on GitHub: one that no run made has no page of its own. */
  | { op: 'open-deployments'; repoPath: string }
  /** The job's panel; with `at`, where the tab asks for the user, ready for the answer or with the spec open. */
  | { op: 'open-job'; jobId: string; at?: AskPlace }
  | { op: 'open-signal'; kind: SignalKind; subject: string }
  | { op: 'open-symbol'; folder: string; name: string }
  | { op: 'open-schedule'; id: string }
  | { op: 'open-agent-setup' }
  /** A page of the app itself, of all the projects; `schedules` is that of the project's own. */
  | { op: 'open-page'; page: 'stats' | 'task-manager' | 'schedules' }
  | { op: 'new-session' }
  | { op: 'commit'; repoPath?: string }
  /** With `service` the merge request of the repository that is named, else one is asked for where there are more. */
  | { op: 'new-pull-request'; repoPath?: string; service?: 'gitlab' }
  | { op: 'pick-task' }
  /** It opens to be written, and is made only when it is saved. */
  | { op: 'write-file'; name: 'note.md' | 'memory.md' | 'CLAUDE.md' }
  | { op: 'set-plan-item'; id: string; done: boolean }
  | { op: 'add-todo'; text: string }
  | { op: 'start-plan-item'; file: 'plan' | 'todos'; id: string }
  /** `startedAt` says which run to stop or to restart: the one that is on screen, and no other that came after it. */
  | { op: 'task'; do: 'start' | 'log'; folder: string; name: string }
  | { op: 'task'; do: 'stop' | 'restart'; folder: string; name: string; startedAt: number }
  | { op: 'answer-confirmation'; id: string; yes: boolean }
  /** Of a session of Claude Code, for the call that is on screen and no other. */
  | { op: 'answer-permission'; sessionId: string; callId: string; yes: boolean }
  | { op: 'queue'; do: 'retry' | 'start-fixer'; entryId: string }
  | { op: 'factory'; do: 'approve-spec' | 'pause' | 'resume'; jobId?: string }
  | { op: 'restart-session'; id: string; busy: boolean }
  | { op: 'bring-back'; id: string }
  | { op: 'undo-change'; sessionId: string; changeId: number }
  | { op: 'review-activity' }
  | { op: 'index-folder'; folder: string }
  /** It opens the place where the user turns it on: its tab, or the project's settings for the activity. */
  | { op: 'turn-on'; what: 'queue' | 'factory' | 'activity' }
  | { op: 'sign-in'; service: string }
  | { op: 'read-again'; sources: SourceName[] };

interface RowButton {
  label: string;
  action: Action;
  /** The question to ask before the action. */
  confirm?: string;
}

/**
 * A line of a widget. With `detail` and `buttons`, or `lines`, it takes two lines, the detail under the text; else it is one line, and
 * a narrow card leaves out the detail, and the `meta` of a row that has a `state`: those are in the row's tooltip.
 */
interface Row {
  key: string;
  /** It says what the rows under it are of, up to the next such row: it is not counted, and never the last in sight. */
  isHeading?: true;
  icon: IconName;
  /** The colour of the icon and of `state`. Never alone: the icon or the state says the same. */
  tone?: Tone;
  text: string;
  detail?: string;
  /**
   * How many lines the detail may take. With 1 it goes under the text only where no row goes out of sight for it. With more it
   * is a text to be read, always under: it has as many as leave in sight the rows that would be there with one line each.
   */
  lines?: number;
  /** The one word that says how it is, always in sight: “approved”, “checks failed”. */
  state?: string;
  /** What is good to know of it: how long ago, how many. */
  meta?: string;
  /** How much of a whole its text tells, from 0 to 1: a thin bar under it. */
  share?: number;
  indent?: number;
  check?: { done: boolean; action: Action };
  open?: Action;
  buttons?: RowButton[];
}

interface Figure {
  key: string;
  value: string;
  label: string;
  tone?: Tone;
  hint?: string;
  /** Where there is no room for all of them, it is shown before the others. */
  isFirst?: true;
  /** The first of what it counts, by name: as many as have room under it, in a card of five rows or more (figures.ts). */
  items?: { key: string; text: string; open: Action }[];
  open?: Action;
}

interface Bar {
  key: string;
  label: string;
  /** From 0 to 1. */
  share: number;
  text: string;
  /** The colour of the bar, and nothing else shows it: `label` or `text` has to say the same (“4 failed”). */
  tone?: Tone;
  /** The column beside it, of the second of the body's `series`. */
  second?: { share: number; text: string };
  /** All that it stands for, when that is more than its label and its text: “Week of Dec 22: 3 opened, 5 closed”. */
  title?: string;
  open?: Action;
}

interface Cell {
  key: string;
  level: 0 | 1 | 2 | 3 | 4;
  /** The colour of the cell, and nothing else shows it: `title` has to say the same (“Run 812: failed”). */
  tone?: Tone;
  /** All that it stands for: its tooltip, and its name for a screen reader. */
  title: string;
  open?: Action;
}

/** The content of a widget, in one of the shapes every app draws; `own` is a component of the app. */
type Body =
  /**
   * `heading` is what the rows are of, in one strong line over them; `addTodo` puts the field for a new todo under them, and
   * `none` says that there are no rows, where the field is there without them. The figures give way to the rows, but with
   * `keepsFigures` it is the rows that are left out where there is no room for both.
   */
  | { kind: 'rows'; rows: Row[]; heading?: string; figures?: Figure[]; keepsFigures?: true; addTodo?: true; none?: string }
  | { kind: 'figures'; figures: Figure[] }
  /** `series` names the two columns that stand side by side, in the order of a bar and its `second`. */
  | { kind: 'bars'; bars: Bar[]; as: 'list' | 'columns'; series?: readonly [string, string] }
  | { kind: 'strip'; cells: Cell[]; rowsPerColumn: number; caption: string }
  | { kind: 'text'; lines: { text: string; strong?: boolean }[] }
  | { kind: 'own' };

/** What could not be read: what it is, why when the source said it, and what can be done. */
interface Trouble {
  text: string;
  /** One reason a line. */
  why?: string;
  act?: RowButton;
}

type ReadyView = {
  state: 'ready';
  body: Body;
  /** Beside the title: “4 open”. */
  count?: string;
  /** All the rows there are, for “+N more”; with `isLeast`, there may be more than that. */
  total?: number;
  isLeast?: true;
  /** Where “Open” goes, when it depends on what there is. */
  opens?: Action;
  /** A line under the content. */
  note?: string;
  /** When it was read, or with `trouble` the oldest part of it, when that is not now. */
  asOf?: number;
  /** A part of it could not be read; the rest is in the body. */
  trouble?: Trouble;
};

type WidgetView =
  | { state: 'loading' }
  | ReadyView
  /** `asOf` as in a ready one. */
  | { state: 'empty'; text: string; act?: RowButton; asOf?: number }
  | { state: 'off' | 'missing'; text: string; act?: RowButton }
  | ({ state: 'error'; last?: ReadyView } & Trouble);

export type { Action, Bar, Body, CatalogEntry, Cell, Figure, IconName, OverviewLayout, Placed, ProjectTabKey, ReadyView, Row, RowButton, Tone, Trouble, WidgetView };
