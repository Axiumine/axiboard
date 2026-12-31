// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the computer says of the agent picked (preview-agent-ask): the selection with its secrets masked, who gets the
// text, and whether the session can be read.

import { useEffect, useRef, useState } from 'react';

import { askAgents } from '@/agents/api';
import type { AgentAskPreview } from '@axiboard/shared/remote/dto-agents-ask';
import { useOnline } from './reads';

export interface Quoted {
  text: string;
  masked: number;
  /** false until the computer has masked it: the text is not shown, and not sent, before that. */
  isReady: boolean;
}

const textIn = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** `goesTo`: the agent's CLI and model, which say who gets the text: changed on the computer, it is asked again. */
export function usePreview(profileId: string, selection: string, fromSessionId: string | null, goesTo: string) {
  const online = useOnline();
  const key = `${profileId}\n${goesTo}`;
  const [read, setRead] = useState<{ key: string; answer: AgentAskPreview } | null>(null);
  const [failed, setFailed] = useState<{ key: string; tries: number; error: string } | null>(null);
  const [quoted, setQuoted] = useState<Quoted>({ text: '', masked: 0, isReady: !selection });
  const [tries, setTries] = useState(0);
  // The selection as the screen was opened with it, until the computer has masked it.
  const unmasked = useRef(selection);
  useEffect(() => {
    if (!online || !profileId) return undefined;
    let isCurrent = true;
    askAgents('preview-agent-ask', [{ profileId, selection: unmasked.current, fromSessionId }]).then(
      (answer) => {
        if (!isCurrent) return;
        setFailed(null);
        setRead({ key, answer });
        if (!unmasked.current) return;
        unmasked.current = '';
        setQuoted({ text: answer.selection, masked: answer.masked, isReady: true });
      },
      // The failure of an agent left behind is not said under the one picked since.
      (error: unknown) => {
        if (isCurrent) setFailed({ key, tries, error: textIn(error) });
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [key, profileId, fromSessionId, online, tries]);
  const edit = (text: string): void => setQuoted((now) => ({ ...now, text }));
  /** What was typed in the box is masked there too, so that what the user reads is what leaves. */
  const remask = (): void => {
    const { text } = quoted;
    askAgents('preview-agent-ask', [{ profileId, selection: text, fromSessionId }]).then(
      (answer) => {
        if (answer.selection === text) return;
        setQuoted((now) => (now.text === text ? { ...now, text: answer.selection, masked: now.masked + answer.masked } : now));
      },
      (error: unknown) => setFailed({ key, tries, error: textIn(error) }),
    );
  };
  // The destination of another agent is not this one's: nothing is said, and nothing sent, until its own is read.
  return {
    preview: read?.key === key ? read.answer : null,
    error: failed?.key === key && failed.tries === tries ? failed.error : null,
    quoted,
    edit,
    remask,
    retry: () => setTries((count) => count + 1),
  };
}
