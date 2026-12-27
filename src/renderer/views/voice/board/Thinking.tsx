// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who thinks now, at what and for how long, with the way to end it.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { VoiceBoard } from '../../../../common/ipc/voice-plan-api';
import type { Doing } from './useBoard';

const AT = { plan: 'is thinking the task through', change: 'is writing the plan again', explanation: 'is explaining' } as const;

export function Thinking({ thinking: { by, at, since, asks }, act }: Readonly<{ thinking: NonNullable<VoiceBoard['thinking']>; act: Doing['act'] }>): ReactElement {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return (
    <div className="voice-thinking">
      <p role="status">
        {asks ? (
          `Nothing has left this computer: ${by.label} waits for your yes.`
        ) : (
          <>
            <span className="voice-pulse" aria-hidden="true" />
            {`${by.label} ${AT[at]}…`}
          </>
        )}
      </p>
      {/* A clock is not read out at every change. */}
      {asks ? null : <span className="voice-line-detail" role="timer">{`${Math.max(0, Math.round((now - since) / 1000))} s`}</span>}
      <button
        type="button"
        className="ws-btn ws-btn--sm"
        onClick={() => {
          act({ act: 'cancel-thinking' });
        }}
      >
        Cancel
      </button>
    </div>
  );
}
