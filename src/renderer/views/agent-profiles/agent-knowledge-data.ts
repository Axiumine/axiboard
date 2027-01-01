// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an agent knows, read from main and read again at every change of the profiles.
import { useCallback, useEffect, useRef, useState } from 'react';
import { textIn } from '../../../common/unknown-values';
import { useIpcEvent } from '../../state/useIpcEvent';
import { onAgentsChanged } from './agents-store';

export interface AgentData<T> {
  /** The last answer; `empty` until there is one. */
  data: T;
  isRead: boolean;
  error: string;
  reload: () => void;
}

interface Read<T> {
  key: string;
  data: T;
  error: string;
}

async function answerOf<T>(key: string, read: () => Promise<T | { error: string }>, empty: T): Promise<Read<T>> {
  const failed = (error: string): Read<T> => ({ key, data: empty, error });
  try {
    const answer = await read();
    if (!answer) return failed('No answer');
    if (typeof answer === 'object' && 'error' in answer) return failed(answer.error);
    return { key, data: answer, error: '' };
  } catch (error) {
    return failed(textIn(error));
  }
}

/** `key` names what `read` reads: another key reads anew, and what was read for the one before is not shown. */
export function useAgentData<T>(key: string, read: () => Promise<T | { error: string }>, empty: T): AgentData<T> {
  const [last, setLast] = useState<Read<T> | null>(null);
  const [again, setAgain] = useState(0);
  const reading = useRef({ read, empty });
  reading.current = { read, empty };
  const reload = useCallback(() => setAgain((count) => count + 1), []);
  useEffect(() => {
    let isCurrent = true;
    void answerOf(key, reading.current.read, reading.current.empty).then((next) => {
      if (isCurrent) setLast(next);
    });
    return () => {
      isCurrent = false;
    };
  }, [key, again]);
  useIpcEvent(onAgentsChanged, reload);
  const mine = last?.key === key ? last : null;
  return { data: mine ? mine.data : empty, isRead: !!mine, error: mine?.error ?? '', reload };
}
