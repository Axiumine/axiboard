// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a dialog asks of main to show it, and what it then does with the token of what was shown. A token is good once:
// when what it is for is refused, what is shown is asked for again, as it is by then.
import { useCallback, useEffect, useState } from 'react';
import { textIn } from '../../../common/unknown-values';

type Answer<T> = T | { error: string };

interface Read<T> {
  /** null while it is asked for, and when it was refused. */
  answer: T | null;
  error: string;
  isReading: boolean;
}

interface Asked<T> extends Read<T> {
  again: () => void;
}

const NOTHING = { answer: null, error: '', isReading: false };

/** Asked at once and at every change of `ask`, which must be stable; null asks nothing. */
export function useAsked<T extends object>(ask: (() => Promise<Answer<T>>) | null): Asked<T> {
  const [read, setRead] = useState<Read<T>>({ ...NOTHING, isReading: ask !== null });
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let isCurrent = true;
    const tell = (next: Partial<Read<T>>): void => {
      if (isCurrent) setRead({ ...NOTHING, ...next });
    };
    tell({ isReading: ask !== null });
    void ask?.().then(
      (answer) => tell('error' in answer ? answer : { answer }),
      (error: unknown) => tell({ error: textIn(error) }),
    );
    return () => {
      isCurrent = false;
    };
  }, [ask, turn]);
  const again = useCallback(() => setTurn((count) => count + 1), []);
  return { ...read, again };
}

/** What main did with a token. A refusal is thrown, for the dialog to show, once `again` asked for a new one. */
export async function spent<T extends object>(call: Promise<Answer<T>>, again: () => void): Promise<T> {
  let answer: Answer<T>;
  try {
    answer = await call;
  } catch (error) {
    again();
    throw error;
  }
  if (!('error' in answer)) return answer;
  again();
  throw new Error(answer.error);
}
