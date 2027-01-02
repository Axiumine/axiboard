// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a view of the terminal interface is, and what the shell gives it. Every area of the interface (views/<area>/index.ts)
// exports its views as `VIEWS`; the shell draws the tabs, the palette, the dialogs and the status line around them.
import type { ComponentType } from 'react';
import type { LiveSessions } from './live-sessions';

/** Where a view belongs: to a session, to a project, or to the whole of Axiboard. */
export type ViewScope = 'session' | 'project' | 'app';

/** What the view is about. A 'session' view always has `sessionId`, a 'project' view always has `projectId`. */
export interface ViewTarget {
  readonly projectId?: string;
  /** The folder the view works in: the project's, one attached to it, or the session's. */
  readonly folder?: string;
  readonly sessionId?: string;
  /** What another view asks this one to show first: a file, a commit, a pull request. */
  readonly focusOn?: Readonly<Record<string, string>>;
}

export interface ViewProps {
  readonly target: ViewTarget;
  /** The keyboard is this view's: a view without it draws no cursor and takes no key. */
  readonly focused: boolean;
}

export interface FrontProps {
  /** Where the interface is. */
  readonly target: ViewTarget;
  /** Where the user is, for what is made new: the side bar's row while it has the keyboard; the target when not said. */
  readonly where?: ViewTarget | undefined;
  /** What the shell has read of the projects and the sessions. */
  readonly data: LiveSessions;
  /** The view on screen, as a front is told; a header is not. */
  readonly viewId?: string | undefined;
}

export interface ViewDefinition {
  /** '<area>.<name>', such as 'git.changes'. */
  readonly id: string;
  /** Sentence case, as in the phone app. */
  readonly title: string;
  /** Its title where it is something else, as the new session's form that resumes one. */
  readonly titleAt?: (target: ViewTarget) => string;
  readonly scope: ViewScope;
  readonly component: ComponentType<ViewProps>;
  /** The remote method without which the view is not offered. */
  readonly needs?: string;
  /** A view only another view opens, as an editor: it has no tab and no palette row of its own until it is open. */
  readonly hidden?: boolean;
  /**
   * Offers what can be done with what is in front (useCommands, useContextMenu of command-registry.ts), whatever view is
   * on screen, and the shell mounts it all along. It takes no room of the page: it draws nothing, or only what floats
   * over it (position absolute), and it takes no key by itself.
   */
  readonly front?: ComponentType<FrontProps>;
  /** One line over the view, as a session's header. It stays one line, so that a terminal under it keeps its size. */
  readonly header?: ComponentType<FrontProps>;
}

/** A key a view takes while it has the keyboard. The status line shows it. */
export interface KeyBinding {
  /** As OpenTUI names it, with its modifiers before it: 'j', 'return', 'escape', 'ctrl+s', 'shift+tab'. */
  readonly key: string;
  /** One or two words for the status line; without it the key works and is not shown. */
  readonly label?: string;
  /** What this page is for: where the line is short it shows first, before the ways out. */
  readonly lead?: boolean;
  readonly run: () => void;
}

/** What the key of a written text does, said as "enter creates" (dialog-prompt.tsx). */
export type PromptVerb = 'accept' | 'add' | 'answer' | 'ask' | 'attach' | 'confirm' | 'create' | 'export' | 'filter' | 'find' | 'import' | 'jump' | 'link' | 'lock' | 'move' | 'open' | 'reject' | 'rename' | 'repair' | 'run' | 'save' | 'send' | 'set' | 'snooze';

/** A choice of a pick dialog, or a row of a list. */
export interface Choice {
  readonly id: string;
  readonly title: string;
  readonly detail?: string;
  readonly disabled?: boolean;
}

export interface OtherYes {
  readonly label: string;
  readonly take: () => void;
}

export interface Dialogs {
  /**
   * Asks before what cannot be undone: `danger` puts the focus on No. `allows`: the yes runs something or lets something
   * in, so it is never one letter. `no` names the button that refuses. `other` is a second yes, on "o" and its button:
   * `take` is called, and the answer is false.
   */
  confirm(asked: { title: string; text: string; yes?: string; no?: string; other?: OtherYes | undefined; danger?: boolean; allows?: boolean }): Promise<boolean>;
  /**
   * One line, or many with `multiline`. null when the user leaves it. `label` says what to type, with an example, where
   * the title does not; `verb` is what the key does.
   */
  prompt(asked: { title: string; verb: PromptVerb; label?: string; initial?: string; multiline?: boolean; secret?: boolean }): Promise<string | null>;
  /** One of a list, with a filter. null when the user leaves it. */
  pick(asked: {
    title: string;
    choices: readonly Choice[];
    initial?: string;
    /** A choice made of what is written in the filter, such as a path, shown first; null when the text makes none. */
    typed?: (text: string) => Choice | null;
  }): Promise<string | null>;
  /**
   * A line that goes away by itself; an error stays until a key. A 'hint', what to do about a key that was not taken, is
   * no error, and the next key takes it away too: it stands over what is to be seen.
   */
  notice(text: string, kind?: 'info' | 'hint' | 'error'): void;
}

export interface Navigation {
  /** Opens a view, or goes to it when it is already open on the same target. */
  open(viewId: string, target: ViewTarget): void;
  close(): void;
  /**
   * The view on screen is about this target now, and is not drawn anew: as a split whose keys go to another session's
   * pane. The tabs, the palette and the actions of the session in front are then of it. A view that calls it draws from
   * its `target` alone.
   */
  follow(target: ViewTarget): void;
  /** A session that is gone for good leaves the history; its terminal or chat, when on screen, closes. */
  forget?(sessionId: string): void;
}
