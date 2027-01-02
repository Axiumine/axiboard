// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The events a phone hears, as { event, args } frames (remote-server.js): the
// built-in ones of remote-api.js and those the remote-* modules add with
// allowEvent(). Their arguments are what the desktop's IPC event carries.

import type { NotificationCounts, OwnCounts, UserNotification } from '../notifications-model';
import type { CodeProblem } from './dto-code';
import type { Confirmation, ContextUsage, SessionAwaiting, SessionBackground, SessionQuiet } from './dto';

/** Each event, by name, with its arguments. */
type RemoteEvents = {
  /** More of a project's past was read, or its activity settings changed: its id, or null for every project. Read its activity again. */
  'activity-changed': [projectId: string | null];
  /** An agent changed, or its sessions did: its id, or null for all of them. Read the agents again. */
  'agent-profiles-changed': [profileId: string | null];
  /** The squads of agents changed. Read them again. */
  'agent-squads-changed': [];
  /** Another remote was chosen for a repository of a project, on 'github' or 'gitlab': the lists read without naming one come from it now. */
  'chosen-remote-changed': [projectId: string, service: string, path: string, remote: string];
  'cli-busy-state': unknown[];
  'cli-subagent-state': unknown[];
  'command-catalog-updated': unknown[];
  /** The keyboard shortcuts of the computer changed. Read them again. */
  'computer-shortcuts-changed': [];
  /** The room the computer's database takes changed, or it is being compacted. Read it again. */
  'database-changed': [];
  /** The questions of sessions that wait for a yes or no: all of them. */
  'confirmations-changed': [open: Confirmation[]];
  /** The apps outside Axiboard, their switch or the last use of one changed. Read them again: it carries no token. */
  'external-apps-changed': [];
  /** A project's factory changed: its id. Read its state again. */
  'factory-changed': [projectId: string];
  /** A file's unsaved text was kept (`dirty`) or dropped (`clean`), on the computer or by another device: its id of get-file-draft. */
  'file-draft-changed': [id: string, state: 'dirty' | 'clean'];
  'git-graph-action-progress': unknown[];
  'git-graph-repo-changed': unknown[];
  'global-settings-changed': unknown[];
  /** A session that continues another one started, or changed id: read get-handoffs again. */
  'handoffs-changed': [];
  'harnesses-changed': unknown[];
  'installers-changed': [state: unknown];
  'knowledge-changed': unknown[];
  'mcp-close-all-diffs': unknown[];
  'mcp-close-tab': unknown[];
  'mcp-diff-resolved': unknown[];
  'mcp-open-diff': unknown[];
  /** What the dashboard a device opened draws, and that it ended. Only that device hears them. */
  /** A download of a local model of the computer started or ended. Read them again. */
  'local-models-changed': [];
  'merge-queue-dashboard-data': [id: string, data: string];
  'merge-queue-dashboard-exit': [id: string];
  /** A project's merge queue changed: its id. Read its state again. */
  'merge-queue-changed': [projectId: string];
  /** Only the device it was sent to hears it. */
  'notification-sent': [notification: UserNotification];
  /** How many every device shows, and what each has of its own (countsFor). */
  'notifications-changed': [counts: NotificationCounts, own?: OwnCounts];
  /** A file this device has open changed on disk: its id of watch-open-file. Only that device hears it. */
  'open-file-changed': [id: string];
  // What the language server of a file the device has open (open-code-file) found in it: all of it, each time.
  'code-problems': [id: string, problems: CodeProblem[]];
  /** The layout of a project's Overview was saved or removed: its id, or null for the common layout. Read it again. */
  'overview-layout-changed': [projectId: string | null];
  /** Sources of a project's Overview changed: its id, or null for every project, and their names. Read again the ones on screen. */
  'overview-source-changed': [projectId: string | null, sources: string[]];
  'process-exited': unknown[];
  'project-plan-changed': unknown[];
  /** A session still wrote plan-tracker.md or todos.md after the project's plan moved into the database: told once for each. */
  'project-plan-straggler': [projectId: string, writer: { file: string; sessionId: string | null }];
  'projects-changed': unknown[];
  'prompt-improver-settings-changed': unknown[];
  'session-alert': unknown[];
  'session-alert-cleared': unknown[];
  /** What a session whose turn is over waits for, or runs in the background, changed; null for what there is none of. */
  'session-awaiting': [sessionId: string, awaiting: SessionAwaiting | null, background: SessionBackground | null];
  /** A session changed something with its tools, or a change was undone: the sessions that changed something. */
  'session-changes-changed': [sessionIds: string[]];
  /** The tokens in an open session's context changed; null when they are no longer known. */
  'session-context': [sessionId: string, context: ContextUsage | null];
  'session-detected': unknown[];
  'session-forked': unknown[];
  'session-notices-changed': unknown[];
  /** A working session went quiet, or is heard again (null). */
  'session-quiet': [sessionId: string, quiet: SessionQuiet | null];
  /** The pull requests of the sessions, or their state, changed. Read them again. */
  'session-pull-requests-changed': [];
  /** A session was set aside or came back. Read them again. */
  'sessions-later-changed': [];
  /** The speech engines of the computer, or a download of one, moved. Read them again. */
  'speech-changed': [];
  'task-output': unknown[];
  'task-state-changed': unknown[];
  'terminal-notification': unknown[];
  /** The waits of sessions or the queue of the night changed. Read them again. */
  'unattended-changed': [];
  /** The voice of the computer is at something else, or its board is. Read it again. */
  'voice-changed': [];
};

type RemoteEvent = keyof RemoteEvents;

/**
 * What only the phone attached to a terminal hears (terminal-fanout.js): its
 * output with the output's sequence number, the replay that starts over, the
 * output it missed, and the terminal's size.
 */
type TerminalEvents = {
  'terminal-data': [sessionId: string, data: string, seq: number];
  'terminal-reset': [sessionId: string, replay: string, seq: number, size: unknown];
  'terminal-overflow': [sessionId: string];
  'terminal-size': [sessionId: string, cols: number, rows: number];
};

/** Every event a phone may hear: the forwarded ones, its terminals', and the hello after the handshake (remote-server.js). */
type DesktopEvent = RemoteEvent | keyof TerminalEvents | 'remote-access-hello';

/** The events, sorted: a desktop test checks them against what the desktop forwards. */
const REMOTE_EVENTS = [
  'activity-changed',
  'agent-profiles-changed',
  'agent-squads-changed',
  'chosen-remote-changed',
  'cli-busy-state',
  'cli-subagent-state',
  'code-problems',
  'command-catalog-updated',
  'computer-shortcuts-changed',
  'confirmations-changed',
  'database-changed',
  'external-apps-changed',
  'factory-changed',
  'file-draft-changed',
  'git-graph-action-progress',
  'git-graph-repo-changed',
  'global-settings-changed',
  'handoffs-changed',
  'harnesses-changed',
  'installers-changed',
  'knowledge-changed',
  'local-models-changed',
  'mcp-close-all-diffs',
  'mcp-close-tab',
  'mcp-diff-resolved',
  'mcp-open-diff',
  'merge-queue-changed',
  'merge-queue-dashboard-data',
  'merge-queue-dashboard-exit',
  'notification-sent',
  'notifications-changed',
  'open-file-changed',
  'overview-layout-changed',
  'overview-source-changed',
  'process-exited',
  'project-plan-changed',
  'project-plan-straggler',
  'projects-changed',
  'prompt-improver-settings-changed',
  'session-alert',
  'session-alert-cleared',
  'session-awaiting',
  'session-changes-changed',
  'session-context',
  'session-detected',
  'session-forked',
  'session-notices-changed',
  'session-pull-requests-changed',
  'session-quiet',
  'sessions-later-changed',
  'speech-changed',
  'task-output',
  'task-state-changed',
  'terminal-notification',
  'unattended-changed',
  'voice-changed',
] as const satisfies readonly RemoteEvent[];

// Every event is listed, and only events.
type Listed = (typeof REMOTE_EVENTS)[number];
// A type check only, nothing reads it: it fails to compile while an event is missing from the list.
const everyEventListed: [RemoteEvent] extends [Listed] ? true : false = true;
// eslint-disable-next-line sonarjs/void-use, @typescript-eslint/no-meaningless-void-operator -- reading it keeps noUnusedLocals quiet about a constant that only checks types
void everyEventListed;

export { REMOTE_EVENTS };
export type { RemoteEvents, RemoteEvent, TerminalEvents, DesktopEvent };
