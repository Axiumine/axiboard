// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// types.ts — what the widgets of a project's Overview are made of: where each one sits in the grid, the few shapes
// every app draws, and the actions they ask the app for.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { SignalKind } from '../activity-types';
import type { SourceName } from './sources';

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
type ProjectTabKey = 'overview' | 'session' | 'plan' | 'todos' | 'files' | 'git' | 'hg' | 'queue' | 'factory' | 'activity' | 'knowledge' | 'env' | 'settings';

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
type IconName =
  | 'session' | 'question' | 'check' | 'cross' | 'clock' | 'play' | 'pause' | 'branch' | 'pull' | 'merge' | 'issue' | 'file'
  | 'folder' | 'commit' | 'tree' | 'job' | 'money' | 'tool' | 'server' | 'shield' | 'graph' | 'phase' | 'todo' | 'note' | 'dot';

type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'busy' | 'info';

/** What a row, a button, a figure or a bar asks the app to do. */
type Action =
  | { op: 'open-tab'; tab: ProjectTabKey; view?: string; repoPath?: string }
  | { op: 'open-session'; id: string }
  | { op: 'open-file'; path: string }
  | { op: 'open-url'; url: string }
  | { op: 'open-pull-request'; repoPath: string; number: number }
  | { op: 'open-merge-request'; repoPath: string; iid: number }
  | { op: 'open-issue'; repoPath: string; number: number }
  | { op: 'open-run'; repoPath: string; runId: number }
  | { op: 'open-job'; jobId: string }
  | { op: 'open-signal'; kind: SignalKind; subject: string }
  | { op: 'open-symbol'; folder: string; name: string }
  | { op: 'open-schedule'; id: string }
  | { op: 'open-agent-setup' }
  | { op: 'new-session' }
  | { op: 'commit'; repoPath?: string }
  | { op: 'new-pull-request'; repoPath?: string }
  | { op: 'pick-task' }
  | { op: 'write-file'; name: 'note.md' | 'CLAUDE.md' }
  | { op: 'set-plan-item'; id: string; done: boolean }
  | { op: 'add-todo'; text: string }
  | { op: 'start-plan-item'; file: 'plan' | 'todos'; id: string }
  | { op: 'task'; do: 'start' | 'stop' | 'restart' | 'log'; folder: string; name: string }
  | { op: 'answer-confirmation'; id: string; yes: boolean }
  | { op: 'queue'; do: 'retry' | 'start-fixer'; entryId: string }
  | { op: 'factory'; do: 'approve-spec' | 'pause' | 'resume'; jobId?: string }
  | { op: 'restart-session'; id: string; busy: boolean }
  | { op: 'bring-back'; id: string }
  | { op: 'undo-change'; sessionId: string; changeId: number }
  | { op: 'review-activity' }
  | { op: 'index-folder'; folder: string }
  | { op: 'turn-on'; what: string }
  | { op: 'sign-in'; service: string }
  | { op: 'read-again'; sources: SourceName[] };

interface RowButton {
  label: string;
  action: Action;
  /** The question to ask before the action. */
  confirm?: string;
}

interface Row {
  key: string;
  icon: IconName;
  tone?: Tone;
  text: string;
  detail?: string;
  meta?: string;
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
  open?: Action;
}

interface Bar {
  key: string;
  label: string;
  /** From 0 to 1. */
  share: number;
  text: string;
  tone?: Tone;
  open?: Action;
}

interface Cell {
  key: string;
  level: 0 | 1 | 2 | 3 | 4;
  tone?: Tone;
  title: string;
  open?: Action;
}

/** The content of a widget, in one of the shapes every app draws; `own` is a component of the app. */
type Body =
  | { kind: 'rows'; rows: Row[]; figures?: Figure[]; addTodo?: true }
  | { kind: 'figures'; figures: Figure[] }
  | { kind: 'bars'; bars: Bar[]; as: 'list' | 'columns' }
  | { kind: 'strip'; cells: Cell[]; rowsPerColumn: number; caption: string }
  | { kind: 'text'; lines: { text: string; strong?: boolean }[] }
  | { kind: 'own' };

/** A widget with its content. `total` counts all the rows, for "+N more". */
type ReadyView = { state: 'ready'; body: Body; count?: string; total?: number; note?: string; asOf?: number };

type WidgetView =
  | { state: 'loading' }
  | ReadyView
  | { state: 'empty'; text: string; act?: RowButton }
  | { state: 'off' | 'missing'; text: string; act?: RowButton }
  | { state: 'error'; text: string; act?: RowButton; last?: ReadyView };

export type {
  Action, Bar, Body, CatalogEntry, Cell, Figure, IconName, OverviewLayout, Placed, ProjectTabKey, ReadyView, Row, RowButton, Tone, WidgetView,
};
