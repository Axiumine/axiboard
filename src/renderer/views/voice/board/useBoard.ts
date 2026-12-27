// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The board as the main process has it, and what the user does with it: one act
// at a time, with why it was not done.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceBoard, VoicePlanAct } from '../../../../common/ipc/voice-plan-api';
import { useIpcEvent } from '../../../state/useIpcEvent';

/** The board; its first answer is old once a change was heard. */
export function useBoard(): VoiceBoard | null {
  const [board, setBoard] = useState<VoiceBoard | null>(null);
  const heard = useRef(false);
  useIpcEvent(window.api.onVoiceBoardChanged, (next) => {
    heard.current = true;
    setBoard(next);
  });
  useEffect(() => {
    void window.api.getVoiceBoard().then((first) => {
      if (!heard.current) setBoard(first);
    });
  }, []);
  return board;
}

export interface Doing {
  /** Why the last thing was not done, or ''. */
  refusal: string;
  act: (act: VoicePlanAct) => void;
  /** Does something else that answers in the same way. */
  run: (ask: () => Promise<string>) => void;
}

/** `about`: what the refusal is about; another one takes it away. */
export function useDoing(about: string): Doing {
  const [refused, setRefused] = useState({ about, why: '' });
  const run = useCallback(
    (ask: () => Promise<string>): void => {
      setRefused({ about, why: '' });
      void ask().then((why) => {
        setRefused({ about, why });
      });
    },
    [about],
  );
  const act = useCallback(
    (what: VoicePlanAct): void => {
      run(() => window.api.actOnVoicePlan(what));
    },
    [run],
  );
  return { refusal: refused.about === about ? refused.why : '', act, run };
}
