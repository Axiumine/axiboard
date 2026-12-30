// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Follows a session's transcript for the Chat (the phone's useTranscript, on
// the desktop's IPC): its last entries once, then only what was written since,
// whenever the sessions change or the CLI stops working. One read at a time;
// a change during a read is picked up by reading again. Everything starts
// over when the session changes.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ChatItem } from '../../../../shared/src/chat/transcript';
import { present } from '../../../common/present';
import { useIpcEvent } from '../../state/useIpcEvent';
import { newFollow, readEarlier, readLatest, startOver } from './transcript-read';
import type { Left, Show } from './transcript-read';

export { FIRST_ENTRIES } from './transcript-read';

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

/** What the reads show, and how they say it. */
function useShown(sessionId: string | null) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(!!sessionId);
  const [left, setLeft] = useState<Left>({ earlier: 0, before: undefined });
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const show = useMemo<Show>(() => ({ setItems, setError, setLoading, setLeft, setLoadingEarlier }), []);
  return { items, error, loading, left, loadingEarlier, show };
}

export function useChatTranscript(sessionId: string | null): ChatTranscript {
  const { items, error, loading, left, loadingEarlier, show } = useShown(sessionId);
  const [follow] = useState(() => newFollow(sessionId));
  const read = useCallback(() => readLatest(follow, show), [follow, show]);

  // A new session: start over, then read it.
  useEffect(() => {
    startOver(follow, show, sessionId);
    if (sessionId) void read();
  }, [sessionId, follow, show, read]);

  useIpcEvent(window.api.onProjectsChanged, (reason) => {
    if (reason === 'sessions') void read();
  });
  useIpcEvent(window.api.onCliBusyState, (id, busy) => {
    if (id === follow.current && !busy) void read();
  });

  const { earlier, before } = left;
  const loadEarlier = useCallback((count: number) => readEarlier(follow, show, before, count), [follow, show, before]);

  return {
    items,
    error,
    loading,
    earlier,
    loadingEarlier,
    loadEarlier:
      earlier > 0 && before !== undefined
        ? (count: number) => {
            void loadEarlier(count);
          }
        : undefined,
  };
}

/** When the user last wrote, as a guess at when the current work began. */
export function lastUserTime(items: ChatItem[]): number | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = present(items[i], 'item of the transcript');
    if (item.kind === 'user' && item.time) {
      const time = Date.parse(item.time);
      return Number.isNaN(time) ? undefined : time;
    }
  }
  return undefined;
}
