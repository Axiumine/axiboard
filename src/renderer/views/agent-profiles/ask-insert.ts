// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What goes into a session's prompt from Ask an agent, never sent: the answer of the agent back to the session it was
// asked from, and the request to consult an agent. Into the box of its Chat, or typed in its terminal by main, which
// checks at that moment that the session waits for no one.
import { useCallback, useEffect, useState } from 'react';
import type { AgentAskOrigin, AgentFailure, AgentInsertHow } from '../../../common/ipc/agents-api';
import { textIn } from '../../../common/unknown-values';
import { useIpcEvent } from '../../state/useIpcEvent';
import { alertOnTarget } from '../../ui/overlay-target';
import { holdsChat, insertFromElsewhere } from '../chat/chat-insert';
import { onAgentsChanged } from './agents-store';

type Answer = { ok: true; text: string } | AgentFailure;

async function answerOf(run: () => Promise<Answer>): Promise<string | null> {
  try {
    const answer = await run();
    if (!('error' in answer)) return answer.text;
    alertOnTarget(answer.error);
  } catch (error) {
    alertOnTarget(textIn(error));
  }
  return null;
}

/** Puts in `sessionId` what `run` gives for the way this window shows it; false when it was refused. */
export async function putInSession(sessionId: string, run: (how: AgentInsertHow) => Promise<Answer>): Promise<boolean> {
  const isChat = holdsChat(sessionId);
  const text = await answerOf(() => run(isChat ? 'draft' : 'type'));
  if (text === null) return false;
  if (isChat) insertFromElsewhere(sessionId, text, 'text');
  return true;
}

export const insertAnswer = (askedSessionId: string, origin: AgentAskOrigin): Promise<boolean> => putInSession(origin.sessionId, (how) => window.api.insertAgentAnswer(askedSessionId, how));

export async function copyAnswer(askedSessionId: string): Promise<boolean> {
  const text = await answerOf(() => window.api.insertAgentAnswer(askedSessionId, 'copy'));
  if (text === null) return false;
  await window.api.writeClipboard(text);
  return true;
}

/** Where the session was asked from; null for any other session. Read again when the agents, and their links, change. */
export function useAskOrigin(sessionId: string | null): AgentAskOrigin | null {
  const [read, setRead] = useState<{ sessionId: string; origin: AgentAskOrigin | null } | null>(null);
  const [again, setAgain] = useState(0);
  const reload = useCallback(() => setAgain((count) => count + 1), []);
  useIpcEvent(onAgentsChanged, reload);
  useEffect(() => {
    if (!sessionId) return undefined;
    let isCurrent = true;
    void window.api.getAgentAskOrigin(sessionId).then(
      (origin) => {
        if (isCurrent) setRead({ sessionId, origin: origin && 'title' in origin ? origin : null });
      },
      () => {},
    );
    return () => {
      isCurrent = false;
    };
  }, [sessionId, again]);
  return read && read.sessionId === sessionId ? read.origin : null;
}
