// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sign that the computer's microphone is open: what it is open for, how
// loud the voice is, and what went wrong. All of it is one button, which
// closes the microphone.
import type * as React from 'react';
import type { ListeningMode, ListeningState } from '../../../common/ipc/listening-api';
import { useListening } from './use-listening';

/** What to do now that it hears. */
const INVITES: Readonly<Record<ListeningMode, string>> = {
  off: '',
  always: '',
  command: 'Say what to do',
  dictation: 'Speak: your words are written',
  test: 'Say something',
};

const OPENING = 'Opening the microphone…';

export function wordsOf({ mode, isHearing, isReady, isSpeaking, isWriting, isCalled, isForStop, problem }: ListeningState): string {
  if (problem !== null) return problem;
  if (isForStop) return isHearing ? 'Say “stop” or “pause”' : OPENING;
  if (isCalled) return INVITES.command;
  if (mode === 'always') return '';
  if (isWriting) return isReady ? 'Writing…' : 'Loading the engine…';
  if (!isHearing) return OPENING;
  return isSpeaking ? 'Listening…' : INVITES[mode];
}

/** What a click does, whatever the microphone is open for. */
function closing({ mode, isAlwaysOn, isForStop }: ListeningState): string {
  if (isForStop) return 'Axiboard listens for a word that stops it. Click to turn always listening off.';
  if (mode === 'always') return 'Axiboard listens for its name. Click to turn always listening off.';
  return isAlwaysOn ? 'Click to close the microphone and turn always listening off.' : 'Click to close the microphone.';
}

const BARS = [0.55, 1, 0.75];

export function Indicator(): React.ReactElement | null {
  const now = useListening();
  if (!now) return null;
  const { state } = now;
  const closes = closing(state);
  return (
    <button
      type="button"
      className="listening"
      data-mode={state.mode}
      data-problem={state.problem !== null}
      title={closes}
      aria-label={closes}
      style={{ '--level': state.level }}
      onClick={() => {
        void window.api.closeMicrophone();
      }}
    >
      <span className="listening-voice" data-speaking={state.isSpeaking} data-writing={state.isWriting} aria-hidden="true">
        {BARS.map((size) => (
          <i key={size} style={{ '--size': size }} />
        ))}
      </span>
      <span className="listening-words" role="status">
        {wordsOf(state)}
      </span>
    </button>
  );
}
