// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Follows a session's transcript for the Chat (the phone's useTranscript, on
// the desktop's IPC): its last entries once, then only what was written since,
// whenever the sessions change or the CLI stops working. One read at a time;
// a change during a read is picked up by reading again. Everything starts
// over when the session changes.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SessionRead } from '../../../../shared/src/remote/dto-files';
import { Transcript } from '../../../../shared/src/chat/transcript';
import type { ChatItem } from '../../../../shared/src/chat/transcript';
import { useIpcEvent } from '../../state/useIpcEvent';

/** A first look at a conversation: its last entries (all of a long one takes seconds to lay out). */
export const FIRST_ENTRIES = 500;

export type ChatTranscript = {
  items: ChatItem[];
  error: string;
  /** Until the first read is back. */
  loading: boolean;
  /** How many messages come before the ones read. */
  earlier: number;
  loadingEarlier: boolean;
  /** Reads `count` of them; missing when there are none. */
  loadEarlier: ((count: number) => void) | undefined;
};

type Left = { earlier: number; before?: number };

export function useChatTranscript(sessionId: string | null): ChatTranscript {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(!!sessionId);
  const [left, setLeft] = useState<Left>({ earlier: 0 });
  const [loadingEarlier, setLoadingEarlier] = useState(false);

  // One generation per session: what an older one still reads is dropped.
  const epoch = useRef(0);
  const current = useRef<string | null>(sessionId);
  // With Claude's thinking, which the chat shows folded.
  const transcript = useRef(new Transcript({ thinking: true }));
  const cursor = useRef(0);
  const reading = useRef(false);
  const again = useRef(false);
  const readingEarlier = useRef(false);

  const read = useCallback(async () => {
    const id = current.current;
    if (!id) return;
    if (reading.current) { again.current = true; return; }
    reading.current = true;
    const mine = epoch.current;
    const live = () => epoch.current === mine;
    try {
      do {
        again.current = false;
        try {
          const first = cursor.current === 0;
          const result = (first
            ? await window.api.readSessionTail(id, FIRST_ENTRIES)
            : await window.api.readSessionEntries(id, cursor.current)) as SessionRead | null | undefined;
          if (!live()) return;
          if (!result) { setLoading(false); continue; }
          if (result.error) {
            // A session that has not written its transcript yet has none to read.
            setError(result.error === 'Session not found in cache' ? '' : result.error);
            setLoading(false);
            continue;
          }
          if (result.reset) {
            // Rewritten, and read again from its start: nothing comes before.
            transcript.current = new Transcript({ thinking: true });
            setLeft({ earlier: 0 });
          }
          cursor.current = result.cursor ?? cursor.current;
          if (typeof result.earlier === 'number') setLeft({ earlier: result.earlier, before: result.before });
          const entries = result.entries || [];
          // Nothing new: the chat stays as it is, instead of being laid out again.
          if (entries.length || result.reset || first) setItems(transcript.current.add(entries));
          setError('');
        } catch (err) {
          if (!live()) return;
          setError(err instanceof Error ? err.message : String(err));
        }
        setLoading(false);
      } while (again.current && live());
    } finally {
      if (live()) reading.current = false;
    }
  }, []);

  // A new session: start over, then read it.
  useEffect(() => {
    epoch.current++;
    current.current = sessionId;
    transcript.current = new Transcript({ thinking: true });
    cursor.current = 0;
    reading.current = false;
    again.current = false;
    readingEarlier.current = false;
    setItems([]);
    setError('');
    setLeft({ earlier: 0 });
    setLoadingEarlier(false);
    setLoading(!!sessionId);
    if (sessionId) void read();
  }, [sessionId, read]);

  useIpcEvent(window.api.onProjectsChanged, (reason) => {
    if (reason === 'sessions') void read();
  });
  useIpcEvent(window.api.onCliBusyState, (id, busy) => {
    if (id === current.current && !busy) void read();
  });

  const { earlier, before } = left;
  const loadEarlier = useCallback(async (count: number) => {
    const id = current.current;
    if (!id || before === undefined || readingEarlier.current) return;
    readingEarlier.current = true;
    setLoadingEarlier(true);
    const mine = epoch.current;
    const into = transcript.current;
    try {
      const result = (await window.api.readSessionBefore(id, before, count)) as SessionRead | null | undefined;
      // Left the session, or its transcript was read again from the start meanwhile: what came is dropped.
      if (epoch.current !== mine || transcript.current !== into) return;
      if (!result) return;
      if (result.error) { setError(result.error); return; }
      setItems(into.prepend(result.entries || []));
      setLeft({ earlier: result.earlier ?? 0, before: result.before });
      setError('');
    } catch (err) {
      if (epoch.current === mine) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (epoch.current === mine) {
        readingEarlier.current = false;
        setLoadingEarlier(false);
      }
    }
  }, [before]);

  return {
    items, error, loading, earlier, loadingEarlier,
    loadEarlier: earlier > 0 && before !== undefined ? (count: number) => { void loadEarlier(count); } : undefined,
  };
}

/** When the user last wrote, as a guess at when the current work began. */
export function lastUserTime(items: ChatItem[]): number | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.kind === 'user' && item.time) {
      const time = Date.parse(item.time);
      return Number.isNaN(time) ? undefined : time;
    }
  }
  return undefined;
}
