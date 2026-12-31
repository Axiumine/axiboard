// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A dictation opened by a page: the main process has the microphone and the
// engine, and tells the page what was said (src/main/listening/dictations.ts).
import type { DictationEvent, DictationRequest } from '../../../common/ipc/listening-api';

export interface DictationHandlers {
  /** A sentence to write. */
  onText: (text: string) => void;
  /** One that could not go where it was said to go, and why. */
  onKept?: (text: string, why: string) => void;
  /** Once, whatever ended it. */
  onEnd: (problem: string | null) => void;
  /** In place of the end: there is no engine to write it. */
  onNoEngine: () => void;
}

export interface OpenDictation {
  /** No more audio: the last words still come, then the end. */
  finish: () => void;
}

export function openDictation(request: DictationRequest, { onText, onKept, onEnd, onNoEngine }: DictationHandlers): OpenDictation {
  const { api } = window;
  let id: number | null = null;
  /** What was told before the number of this one was. */
  const early: DictationEvent[] = [];
  const take = (event: DictationEvent): void => {
    if (event.id !== id) return;
    if (event.type === 'text') onText(event.text);
    else if (event.type === 'kept') onKept?.(event.text, event.why);
    else {
      stopListening();
      onEnd(event.problem);
    }
  };
  const stopListening = api.onDictationHeard((event) => {
    if (id === null) early.push(event);
    else take(event);
  });
  const opened = api.openDictation(request).then((given) => {
    id = given;
    if (given === null) {
      stopListening();
      onNoEngine();
    }
    for (const event of early) take(event);
    return given;
  });
  return {
    finish: () => {
      void opened.then((given) => {
        if (given !== null) void api.endDictation(given);
      });
    },
  };
}
