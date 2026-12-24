// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sign that the computer's microphone is open: what it is open for, how
// loud the voice is, and what went wrong. All of it is one button, which
// closes the microphone.
import * as React from 'react';
import type { ListeningMode, ListeningNow, ListeningState } from '../../../common/ipc/listening-api';
import { useIpcEvent } from '../../state/useIpcEvent';

/** What to do now that it hears. */
const INVITES: Readonly<Record<ListeningMode, string>> = {
  off: '', always: '', command: 'Say what to do', dictation: 'Speak: your words are written', test: 'Say something',
};

export function wordsOf({ mode, isHearing, isReady, isSpeaking, isWriting, isCalled, problem }: ListeningState): string {
  if (problem !== null) return problem;
  if (isCalled) return INVITES.command;
  if (mode === 'always') return '';
  if (isWriting) return isReady ? 'Writing…' : 'Loading the engine…';
  if (!isHearing) return 'Opening the microphone…';
  return isSpeaking ? 'Listening…' : INVITES[mode];
}

const BARS = [0.55, 1, 0.75];

/** What the main process says of the microphone; null before it does. */
function useListening(): ListeningNow | null {
  const [now, setNow] = React.useState<ListeningNow | null>(null);
  useIpcEvent((listener: (now: ListeningNow) => void) => window.api.onListeningChanged(listener), setNow);
  React.useEffect(() => { void window.api.getListening().then((asked) => { setNow(told => told ?? asked); }); }, []);
  return now;
}

export function Indicator(): React.ReactElement | null {
  const now = useListening();
  if (!now) return null;
  const { state } = now;
  const isAlways = state.mode === 'always';
  const closes = isAlways ? 'Axiboard listens for its name. Click to turn always listening off.' : 'Click to close the microphone.';
  return (
    <button type="button" className="listening" data-mode={state.mode} data-problem={state.problem !== null} title={closes} aria-label={closes} style={{ '--level': state.level }} onClick={() => { void window.api.closeMicrophone(); }}>
      <span className="listening-voice" data-speaking={state.isSpeaking} data-writing={state.isWriting} aria-hidden="true">
        {BARS.map(size => <i key={size} style={{ '--size': size }} />)}
      </span>
      <span className="listening-words" role="status">{wordsOf(state)}</span>
    </button>
  );
}
