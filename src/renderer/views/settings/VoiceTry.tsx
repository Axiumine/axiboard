// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice › Try it: how loud the microphone hears the voice, and what
// the engine writes of it. The text is on the page alone, and goes with it.
import * as React from 'react';
import type { ListeningNow } from '../../../common/ipc/listening-api';
import { openDictation, type OpenDictation } from '../listening/dictation';

const BUTTON = 'settings-check-updates-btn';

interface Try {
  text: string;
  isOpen: boolean;
  problem: string | null;
}

/** The one try there is, and what starts and ends it. It ends with the page. */
function useTry(): { now: Try | null; start: () => void; stop: () => void } {
  const [now, setNow] = React.useState<Try | null>(null);
  const open = React.useRef<OpenDictation | null>(null);
  const change = (change: (before: Try) => Partial<Try>): void => {
    setNow((before) => before && { ...before, ...change(before) });
  };
  const end = (problem: string | null): void => {
    open.current = null;
    change(() => ({ isOpen: false, problem }));
  };
  const start = (): void => {
    setNow({ text: '', isOpen: true, problem: null });
    open.current = openDictation(
      { isTest: true },
      {
        onText: (text) => {
          change(({ text: before }) => ({ text: `${before} ${text}`.trim() }));
        },
        onEnd: end,
        onNoEngine: () => {
          end('Download an engine first.');
        },
      },
    );
  };
  const stop = (): void => {
    open.current?.finish();
  };
  React.useEffect(
    () => () => {
      open.current?.finish();
    },
    [],
  );
  return { now, start, stop };
}

/** What was written, or that nothing was. */
function TryResult({ now }: Readonly<{ now: Try }>): React.ReactElement {
  const isSilent = !now.isOpen && now.problem === null && now.text === '';
  return (
    <>
      <output className="voice-try-text">{isSilent ? 'No voice was heard.' : now.text}</output>
      {now.problem === null ? null : (
        <div className="settings-notice" role="alert">
          {now.problem}
        </div>
      )}
    </>
  );
}

export function VoiceTry({ listening }: Readonly<{ listening: ListeningNow | null }>): React.ReactElement {
  const { now, start, stop } = useTry();
  return (
    <div className="settings-field settings-field-wide">
      <div className="settings-field-info">
        <span className="settings-label">Try it</span>
        <div className="settings-description">Say something: this shows how loud it is heard and what is written. Nothing of it is kept.</div>
      </div>
      <div className="settings-field-control voice-try">
        {now?.isOpen ? (
          <>
            <button type="button" className={BUTTON} onClick={stop}>
              Stop
            </button>
            <meter min={0} max={1} value={listening?.state.level ?? 0} aria-label="How loud your voice is" />
          </>
        ) : (
          <button type="button" className={BUTTON} onClick={start}>
            Try it
          </button>
        )}
        {now ? <TryResult now={now} /> : null}
      </div>
    </div>
  );
}
