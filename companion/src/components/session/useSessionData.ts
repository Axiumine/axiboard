// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { lastUserTime, useTranscript } from '@/components/chat/useTranscript';
import { useSeconds } from '@/components/session/useSeconds';
import type { SessionView } from '@/projects/tabs';
import { useMinute } from '@/projects/queries';
import { moveLine } from '@/sessions/drafts';
import { useSessionLaunch } from '@/sessions/launch-again';
import { elapsedLabel, sessionState, type Session } from '@/sessions/model';
import { typeIn } from '@/sessions/type-in';
import { onDesktopEvent, request, useConnection } from '@/store/connection';
import { awaitingShort } from '@axiboard/shared/session-awaiting-text';

// The plain terminals seen in the list, by id. The computer takes one out of the list as soon as it ends, and a page
// may still show it, or show it again: a project page remembers the session it had open.
const terminals = new Map<string, Session>();

/** Whether a session was seen to be a plain terminal, listed or not any more. */
export const wasTerminal = (sessionId: string): boolean => terminals.has(sessionId);

/**
 * The session as the list has it. A plain terminal seen there goes on being one,
 * and `gone` says that the list no longer has it.
 */
function useKeptTerminal(listed: Session | undefined, sessionId: string): { session: Session | undefined; gone: boolean } {
  useEffect(() => {
    if (listed?.type === 'terminal') terminals.set(sessionId, listed);
  }, [listed, sessionId]);
  const kept = listed ? undefined : terminals.get(sessionId);
  return { session: kept ?? listed, gone: !!kept };
}

/**
 * Everything a view of one session reads: the session, its live state, its
 * conversation and what waits for review, plus resume and fork. The session's
 * own screen and a project's Session tab share it. `onIdChange` hears the new
 * id of a fork or a Codex session once its transcript appears.
 */
export function useSessionData(id: string, onIdChange?: (next: string) => void) {
  const [asked, setAsked] = useState(id);
  const [sessionId, setSessionId] = useState(id);
  // Pointed at another session (the Session tab switching): follow it.
  if (id !== asked) {
    setAsked(id);
    setSessionId(id);
  }
  const online = useConnection((s) => s.status.state === 'online');
  const live = useConnection((s) => s.live[sessionId]);
  const refreshLive = useConnection((s) => s.refreshLive);
  const [starting, setStarting] = useState(false);

  const projects = useQuery({ queryKey: ['projects'], queryFn: () => request('get-projects', [false]), enabled: online });
  const listed = (projects.data || []).flatMap((f) => f.sessions).find((s) => s.sessionId === sessionId);
  const { session, gone } = useKeptTerminal(listed, sessionId);
  const isTerminal = session?.type === 'terminal';
  const state = sessionState(live);
  const running = state !== 'idle';
  // The track's name for the subtitle. Read once in a while, not on every
  // change the computer reports (as the project pages do): names rarely change.
  const trackNames = useQuery({
    queryKey: ['track-names'],
    queryFn: async () => {
      const tree = await request('get-project-tree', [false]);
      return Object.fromEntries(tree.projects.flatMap((p) => p.tracks.map((t) => [t.id, t.name]))) as Record<string, string>;
    },
    enabled: online && !!session?.trackId,
    staleTime: 5 * 60_000,
  });
  const track = session?.trackId ? trackNames.data?.[session.trackId] : undefined;
  // Read on both views: the chat is ready when switched to, and the last
  // message says roughly since when the session works.
  const transcript = useTranscript(sessionId, !isTerminal);
  const now = useSeconds(state === 'busy');
  const since = live?.busySince ?? lastUserTime(transcript.items);
  const working = state === 'busy' && since ? elapsedLabel(now - since) : undefined;
  const minute = useMinute();
  const awaiting = live?.awaiting && awaitingShort(live.awaiting, Math.max(minute, live.awaiting.since));
  const diffs = useConnection((s) => s.diffs);
  const waiting = Object.values(diffs).filter((d) => d.sessionId === sessionId);
  // Not in the list and with nothing saved: the computer refuses to resume or fork it.
  const unsaved = !session && transcript.missing;
  // Its program ended before it wrote anything: the computer may have what it was started with.
  const startable = !!useSessionLaunch(sessionId, unsaved && !running);

  useEffect(
    () =>
      onDesktopEvent((event, args) => {
        if ((event === 'session-detected' || event === 'session-forked') && args[0] === sessionId) {
          moveLine(args[0], args[1]);
          setSessionId(args[1]);
          onIdChange?.(args[1]);
        }
      }),
    [sessionId, onIdChange],
  );

  const send = useCallback(
    (data: string) => {
      void typeIn(sessionId, data);
    },
    [sessionId],
  );

  /** Resume or fork; the session that runs now, or null when it did not start (already said). */
  const launch = useCallback(
    async (mode: 'resume' | 'fork'): Promise<string | null> => {
      setStarting(true);
      try {
        const result = await request<{ sessionId?: string; error?: string }>('launch-session', [{ mode, sessionId }]);
        if (result.error || !result.sessionId) throw new Error(result.error || 'Could not start the session');
        await refreshLive();
        return result.sessionId;
      } catch (err: any) {
        Alert.alert(mode === 'fork' ? 'Could not fork' : 'Could not resume', err.message);
        return null;
      } finally {
        setStarting(false);
      }
    },
    [sessionId, refreshLive],
  );

  return { sessionId, session, gone, unsaved, startable, isTerminal, state, running, track, transcript, working, awaiting, waiting, send, launch, starting };
}

export type SessionData = ReturnType<typeof useSessionData>;

/**
 * Chat or terminal. Once opened, the terminal stays: back on the chat it goes
 * on loading and following the session behind it, and coming back is instant.
 */
export function useSessionView(initial: SessionView | undefined) {
  const [view, setView] = useState<SessionView>(initial === 'terminal' ? 'terminal' : 'chat');
  const [terminalOpened, setTerminalOpened] = useState(initial === 'terminal');
  const showView = useCallback((next: SessionView) => {
    setView(next);
    if (next === 'terminal') setTerminalOpened(true);
  }, []);
  return { view, showView, terminalOpened };
}
