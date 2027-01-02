// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the terminal interface knows of the engine: it runs in the same process, and this is the only door between them.
import type { Params, RemoteMethod, Result } from '@axiboard/shared/remote/contract';
import type { DesktopEvent } from '@axiboard/shared/remote/events';
import type { ComputerMethod, ComputerParams, ComputerResult } from './computer-methods';
import type { AskListener } from './window-wire';

/**
 * An event only the computer hears (an `on` member of window.api): the engine's link forwards those it lists.
 * 'git-running-changed' is the program's own (engine/git-running.ts).
 */
export type ComputerEvent =
  | 'status-update'
  | 'mcp-open-file'
  | 'open-in-app'
  | 'place-folder-asked'
  | 'file-changed'
  | 'session-last-output'
  | 'handoffs-changed'
  | 'shortcuts-changed'
  | 'project-plan-straggler'
  | 'project-note-changed'
  | 'project-tasks-changed'
  | 'claude-accounts-changed'
  | 'other-clis-changed'
  | 'remote-access-status'
  | 'git-running-changed'
  | 'updater-event'
  | 'external-apps-changed'
  | 'lsp-message'
  | 'lsp-state'
  | 'language-servers-changed'
  | 'opened-files-changed'
  | 'draft-changed'
  | 'voice-turns-changed'
  | 'voice-board-changed'
  | 'voice-thinkers-changed'
  | 'local-model-changed'
  | 'app-command-asked';

/** A Git action that a window of this program started and that has not ended. */
export interface GitRunning {
  /** The project's id, scoped to Mercurial when it was run there. */
  readonly id: string;
  readonly folder: string;
  readonly actionId: string;
  /** What it told last. */
  readonly lines: readonly string[];
}

/** One that ended, as 'git-running-changed' says it: why not ('' when it went through), and whether this window started it. */
export interface GitEnded extends Omit<GitRunning, 'lines'> {
  readonly error: string;
  readonly mine: boolean;
}

/** An event of the engine, as a phone gets it or as the computer does: its name and its arguments. */
export interface LinkEvent {
  readonly event: DesktopEvent | ComputerEvent;
  readonly args: readonly unknown[];
}

export interface Link {
  /** Calls a method of the remote API (src/main/remote-api.ts). Rejects with the message the engine gave. */
  request<M extends RemoteMethod>(method: M, ...params: Params<M>): Promise<Result<M>>;
  /** Calls one of the few methods that only the computer has (computer-methods.ts): a phone never gets them. */
  computer<M extends ComputerMethod>(method: M, ...params: ComputerParams<M>): Promise<ComputerResult<M>>;
  /** Hears every event, the output of the attached terminals too. Answers how to stop. */
  onEvent(listener: (event: LinkEvent) => void): () => void;
  /** Whether this engine has the method. */
  has(method: RemoteMethod): boolean;
  /** Of a second window (window-client.ts): the engine is the first one's, and quitting closes this window alone. */
  readonly second?: boolean;
  /** What the windows of this program run on repositories. None where nothing keeps it. */
  readonly gitRunning?: () => Promise<readonly GitRunning[]>;
  /** Gives up the download of a new version, or its check. None where the program does not download one. */
  readonly stopUpdate?: () => Promise<void>;
  /**
   * The view of the voice came on screen, or left it: the local model is read before it is asked, and a list is no longer
   * there to choose from. None where there is no voice, as in a second window.
   */
  readonly voiceShown?: (isShown: boolean) => void;
}

/** What a system notification of the app says: a session needs the person or has finished, or an agent tells something. */
export interface Alert {
  readonly title: string;
  readonly body: string;
}

/** The new version is in place: what this program becomes (ui/restart.ts). */
export interface Restart {
  readonly version: string;
  readonly launcher: string;
  /** The command that goes back to the version before, for a shell. */
  readonly goBack: string;
}

/** A restart into a new version that was asked for, here or on a paired device. */
export interface RestartAsk {
  readonly version: string;
  /** What is asked before it is installed, when its build provenance could not be checked. */
  readonly unchecked?: string;
  /** Puts it in place; null when it could not, which the update's state says. */
  readonly install: () => Promise<Restart | null>;
  /** Not now: it stays ready. */
  readonly stay: () => void;
}

/** The engine, as server/src/engine/start.ts gives it to the interface. */
export interface Engine {
  readonly link: Link;
  readonly version: string;
  readonly dataDir: string;
  /**
   * Hears each system notification the desktop app would show, as its Notifications settings decide; ui/alerts.ts puts
   * them to the terminal. Answers how to stop. A made-up engine, as the demo's, has none.
   */
  readonly onAlert?: (listener: (alert: Alert) => void) => () => void;
  /**
   * Hears a second window that asks to be let in (--attach), which only the person's yes does: the first window's engine
   * alone has it. Answers how to stop.
   */
  readonly onWindowAsk?: (listener: AskListener) => () => void;
  /** Hears the restart into a new version, which the first window does. Answers how to stop. */
  readonly onRestart?: (listener: (asked: RestartAsk) => void) => () => void;
  /** Hears that the first window ended: a second one then ends too. */
  readonly onEnd?: (listener: () => void) => void;
  /** Stops in order, as the desktop app does when it quits: herdr-core keeps the sessions. Resolves when the database is closed. */
  stop(): Promise<void>;
}
