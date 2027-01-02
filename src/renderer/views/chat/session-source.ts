// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Chat reads of the desktop's own state for a session: its CLI, its
// folder, whether it runs and whether it works or waits. The shell keeps these
// in plain Maps (app/shell/state.ts) that nothing observes: `useChatActivity`
// follows the events that change them.
import { useEffect, useReducer, useRef, useState } from 'react';
import type { OtherCli } from '../../../../shared/src/other-cli';
import { app, attentionSessions, openSessions, projectWindow, sessionBusyState, sessionMap } from '../../app/shell/state';
import { projectHelpers } from '../projects/helpers-island';
import { useIpcEvent } from '../../state/useIpcEvent';

/** What the session does now: works, waits for an answer, or neither. */
export type ChatActivity = 'busy' | 'attention' | 'idle';

export type ChatSessionInfo = {
  /** The CLI's name: "Claude", "Codex", "OpenCode"; "Terminal" for a shell. */
  cli: string;
  /** A shell without an agent has no conversation. */
  isShell: boolean;
  /** Its terminal is open and alive: a line can be typed into it. */
  running: boolean;
  /** Where relative file paths in the conversation start. */
  cwd: string | undefined;
};

type SessionLike = { sessionId: string; runtime?: string; type?: string; otherCli?: OtherCli; projectPath?: string };

const LABELS: Record<string, string> = { claude: 'Claude', codex: 'Codex', opencode: 'OpenCode' };

/** A CLI's name. Sessions from before the desktop recorded the CLI are Claude's. */
export function cliLabel(session: Partial<SessionLike> | null | undefined): string {
  if (session?.type === 'terminal') return 'Terminal';
  const id = session?.runtime || 'claude';
  return LABELS[id] ?? id.charAt(0).toUpperCase() + id.slice(1);
}

function sessionOf(sessionId: string): SessionLike | null {
  const entry = openSessions.get(sessionId);
  return (entry && entry.session) || sessionMap().get(sessionId) || null;
}

/** The CLI's id, as the command catalog takes it. */
export function sessionRuntime(sessionId: string): string {
  return sessionOf(sessionId)?.runtime || 'claude';
}

export function readSessionInfo(sessionId: string): ChatSessionInfo {
  const session = sessionOf(sessionId);
  const entry = openSessions.get(sessionId);
  return {
    cli: cliLabel(session),
    isShell: session?.type === 'terminal',
    // A project's own window has no terminals: what runs is what the main process says.
    running: entry ? !entry.closed : !!projectWindow() && app.activePtyIds.has(sessionId),
    cwd: entry?.cwd || session?.projectPath,
  };
}

/** What `resolveTerminalFiles` needs to find a file a message names: the folder, the project's root and its folders. */
export function fileContextOf(sessionId: string): { cwd: string | undefined; projectRoot: string | null; folders: string[] } {
  const session = sessionOf(sessionId);
  const entry = openSessions.get(sessionId);
  let project: { root?: string; folders?: { path: string }[] } | undefined;
  try {
    project = projectHelpers().projectForSession(session)?.project;
  } catch {
    project = undefined;
  }
  return {
    cwd: entry?.cwd || session?.projectPath,
    projectRoot: project?.root || null,
    folders: (project?.folders || []).map((folder) => folder.path),
  };
}

const workOf = (sessionId: string): ChatActivity => (sessionBusyState.get(sessionId) === true ? 'busy' : 'idle');

function initialActivity(sessionId: string): ChatActivity {
  return attentionSessions.has(sessionId) ? 'attention' : workOf(sessionId);
}

/**
 * The session's CLI, whether it runs, and what it does now, kept up to date from
 * the events of the main process (busy state, notifications, exits).
 */
export function useChatSession(sessionId: string | null): ChatSessionInfo & { activity: ChatActivity } {
  const [activity, setActivity] = useState<ChatActivity>(() => (sessionId ? initialActivity(sessionId) : 'idle'));
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const last = useRef(sessionId);
  useEffect(() => {
    if (last.current === sessionId) return;
    last.current = sessionId;
    setActivity(sessionId ? initialActivity(sessionId) : 'idle');
  }, [sessionId]);

  useIpcEvent(window.api.onCliBusyState, (id, busy) => {
    if (id !== sessionId) return;
    // Working again: whatever it waited for was answered.
    if (busy) setActivity('busy');
    else setActivity((now) => (now === 'attention' ? now : 'idle'));
    redraw();
  });
  useIpcEvent(window.api.onTerminalNotification, (id, _message, kind) => {
    if (id !== sessionId) return;
    if (kind === 'attention') setActivity('attention');
    else if (kind === 'idle') setActivity('idle');
    else if (kind === 'answered') setActivity(workOf(id));
  });
  useIpcEvent(window.api.onProcessExited, (id) => {
    if (id !== sessionId) return;
    setActivity('idle');
    redraw();
  });
  useIpcEvent(window.api.onSessionDetected, redraw);

  // A terminal that opens after the Chat did is noticed at the next event; a slow beat covers the rest.
  useEffect(() => {
    const timer = window.setInterval(redraw, 5000);
    return () => window.clearInterval(timer);
  }, []);

  const info = sessionId ? readSessionInfo(sessionId) : { cli: 'Claude', isShell: false, running: false, cwd: undefined };
  return { ...info, activity: info.running ? activity : 'idle' };
}
