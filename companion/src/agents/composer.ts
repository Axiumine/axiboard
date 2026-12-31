// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Words put in the composer of a session's Chat, not sent: after what is being written there already.

import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { create } from 'zustand';

import { getDraft, setDraftText } from '@/sessions/drafts';
import { useConnection } from '@/store/connection';

/** The last session on screen that was asked to show its Chat. */
const useChatAsk = create<{ sessionId: string; at: number }>(() => ({ sessionId: '', at: 0 }));

/** A screen of `sessionId` turns to its Chat when words are put there for the user to read. */
export function useChatAsked(sessionId: string, showChat: () => void): void {
  const at = useChatAsk((state) => (state.sessionId === sessionId ? state.at : 0));
  const seen = useRef(at);
  useEffect(() => {
    if (at === seen.current) return;
    seen.current = at;
    if (at) showChat();
  }, [at, showChat]);
}

export function putInComposer(sessionId: string, words: string): void {
  const before = getDraft(sessionId).text;
  setDraftText(sessionId, before.trim() ? `${before}\n${words}` : words);
}

/** Opens the session on its Chat, with the words in its composer. */
export function openSessionWithWords(sessionId: string, words: string): void {
  putInComposer(sessionId, words);
  // Already the session in sight: a second copy of its screen is not stacked on it.
  if (useConnection.getState().viewing === sessionId) return useChatAsk.setState((state) => ({ sessionId, at: state.at + 1 }));
  router.push({ pathname: '/session/[id]', params: { id: sessionId, tab: 'chat' } });
}
