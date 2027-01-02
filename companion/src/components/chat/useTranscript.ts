// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useEffect, useRef, useState } from 'react';

import { Transcript, type ChatItem } from '@axiboard/shared/chat/transcript';
import { onDesktopEvent, request, useCapability, useConnection } from '@/store/connection';

const FIRST_READ_TIMEOUT_MS = 60_000;
// A first look at a conversation: its last entries. All of a long one takes
// seconds to decrypt and lay out, and the app does nothing else meanwhile.
const FIRST_ENTRIES = 500;

/** What the reading of one session keeps: a new session id starts a new one. */
function newReading() {
  // With Claude's thinking, which the chat shows folded. Not live once left.
  return { live: true, transcript: new Transcript({ thinking: true }), cursor: 0, reading: false, again: false, readingEarlier: false };
}

/**
 * Follow a session's transcript: read its last entries once (all of it from a
 * computer that cannot send only those), then only what was written since,
 * whenever the computer says sessions changed. Off (`enabled` false) for a
 * plain terminal, which has none. `loading` until the first read is back;
 * `earlier` is how many messages come before the ones read, and `loadEarlier`
 * reads some of them (missing when there are none, or with a computer that
 * cannot send them). Leaving the session stops the reading; another session id
 * (a fork, Codex getting its own) starts over from nothing. `missing`: the
 * computer has nothing saved for this session.
 */
export function useTranscript(sessionId: string, enabled = true) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  // The messages not read yet, and the place they end (the computer's, for the next read before it).
  const [left, setLeft] = useState<{ earlier: number; before?: number }>({ earlier: 0 });
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const online = useConnection((s) => s.status.state === 'online');
  const canTail = useCapability('read-session-tail');
  const canLoadEarlier = useCapability('read-session-before');
  const current = useRef(newReading());
  const [shown, setShown] = useState(sessionId);
  if (shown !== sessionId) {
    setShown(sessionId);
    setItems([]);
    setError('');
    setMissing(false);
    setLoading(true);
    setLeft({ earlier: 0 });
    setLoadingEarlier(false);
  }
  // Before the effect that reads (effects run in order).
  useEffect(() => {
    const at = newReading();
    current.current = at;
    return () => {
      at.live = false;
    };
  }, [sessionId]);

  // One read at a time; a change during a read is picked up by reading again.
  const read = useCallback(async () => {
    const at = current.current;
    if (at.reading) {
      at.again = true;
      return;
    }
    at.reading = true;
    try {
      do {
        at.again = false;
        try {
          // The first read may carry a long conversation: more time than a call usually gets.
          const first = at.cursor === 0;
          const result = first && canTail ? await request('read-session-tail', [sessionId, FIRST_ENTRIES], { timeoutMs: FIRST_READ_TIMEOUT_MS }) : await request('read-session-entries', [sessionId, at.cursor], { timeoutMs: first ? FIRST_READ_TIMEOUT_MS : undefined });
          // Left the session meanwhile: what came is dropped, and nothing more is read.
          if (!at.live) return;
          // A session that has not written its transcript yet has none to read.
          const none = result.error === 'Session not found in cache';
          setMissing(none);
          if (result.error) {
            setError(none ? '' : result.error);
            setLoading(false);
            continue;
          }
          if (result.reset) {
            // Rewritten, and read again from its start: nothing comes before.
            at.transcript = new Transcript({ thinking: true });
            setLeft({ earlier: 0 });
          }
          at.cursor = result.cursor ?? at.cursor;
          if (typeof result.earlier === 'number') setLeft({ earlier: result.earlier, before: result.before });
          const entries = result.entries || [];
          // Nothing new: the chat stays as it is, instead of being laid out again.
          if (entries.length || result.reset || first) setItems(at.transcript.add(entries));
          setError('');
        } catch (err: any) {
          if (!at.live) return;
          setError(err.message);
        }
        setLoading(false);
      } while (at.again && at.live);
    } finally {
      at.reading = false;
    }
  }, [sessionId, canTail]);

  const { earlier, before } = left;
  const loadEarlier = useCallback(
    async (count: number) => {
      const at = current.current;
      if (before === undefined || at.readingEarlier) return;
      at.readingEarlier = true;
      setLoadingEarlier(true);
      const into = at.transcript;
      try {
        const result = await request('read-session-before', [sessionId, before, count], { timeoutMs: FIRST_READ_TIMEOUT_MS });
        // Left the session, or its transcript was read again from the start meanwhile: what came is dropped.
        if (!at.live || at.transcript !== into) return;
        if (result.error) throw new Error(result.error);
        setItems(into.prepend(result.entries || []));
        setLeft({ earlier: result.earlier ?? 0, before: result.before });
        setError('');
      } catch (err: any) {
        if (at.live) setError(err.message);
      } finally {
        at.readingEarlier = false;
        if (at.live) setLoadingEarlier(false);
      }
    },
    [sessionId, before],
  );

  useEffect(() => {
    if (online && enabled) read();
  }, [online, enabled, read]);
  useEffect(
    () =>
      enabled
        ? onDesktopEvent((event, args) => {
            if (event === 'projects-changed' || (event === 'cli-busy-state' && args[0] === sessionId && !args[1])) read();
          })
        : undefined,
    [enabled, read, sessionId],
  );

  return {
    items,
    error,
    missing,
    loading: enabled && loading,
    earlier,
    loadingEarlier,
    loadEarlier: canLoadEarlier && earlier > 0 && before !== undefined ? loadEarlier : undefined,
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
