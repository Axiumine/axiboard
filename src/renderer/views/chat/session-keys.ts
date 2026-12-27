// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What types an answer into the prompt a session waits on, for the cards of the Chat (a question, a plan).
import { createContext, useMemo } from 'react';
import { typeKeys } from '../../../../shared/src/chat/answer-keys';

export type TypeAnswer = (keys: string[]) => void;

/** Null: the prompt is answered in the terminal only. */
export const SessionKeysContext = createContext<TypeAnswer | null>(null);

const pause = (ms: number) =>
  new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });

/** For a running session of Claude Code: the keys are those of its prompts. */
export function useSessionKeys(sessionId: string | null, session: { cli: string; running: boolean }): TypeAnswer | null {
  const answers = session.running && session.cli === 'Claude';
  return useMemo(() => {
    if (!sessionId || !answers) return null;
    return (keys) => {
      void typeKeys(keys, (data) => window.api.sendInput(sessionId, data), pause);
    };
  }, [sessionId, answers]);
}
