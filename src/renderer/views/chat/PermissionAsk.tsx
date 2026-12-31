// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Claude Code asks a permission for, above the composer: the tool, all of what it is for, Deny, Allow and a way
// to the terminal. The call comes with what the session waits for (views/needs/session-waits.ts), and only when it is
// certain which one is asked for (asked-permissions.ts).
import { useEffect, useState } from 'react';
import type { PermissionCall } from '../../../../shared/src/permission-call';

/** The buttons sleep this long after a request appears: a click already on its way must not answer it. */
const GUARD_MS = 600;

/** One request. It is a new one for each call (its key), so its guard starts again. */
export function PermissionAsk({ sessionId, call, look, onOpenTerminal }: Readonly<{ sessionId: string; call: PermissionCall; look: () => void; onOpenTerminal: () => void }>) {
  const [step, setStep] = useState<'guard' | 'choose' | 'sent'>('guard');
  const [error, setError] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setStep((now) => (now === 'guard' ? 'choose' : now)), GUARD_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const answer = async (yes: boolean) => {
    setStep('sent');
    const told = await window.api.answerPermission(sessionId, call.callId, yes).catch((reason: unknown) => ({ error: String(reason) }));
    if ('error' in told) {
      setError(told.error);
      setStep('choose');
    }
    look();
  };
  const off = step !== 'choose';
  return (
    <section className="chat-ask" role="alert" aria-label="Permission asked">
      <div className="chat-ask-title">{call.tool === 'Bash' ? 'Claude wants to run a command' : `Claude wants to use ${call.tool}`}</div>
      <pre className="chat-ask-text" tabIndex={0}>
        {call.text}
      </pre>
      {error ? <div className="chat-ask-error">{error}</div> : null}
      <div className="chat-ask-actions">
        <button type="button" className="chat-link" onClick={onOpenTerminal}>
          Open terminal
        </button>
        <button type="button" className="chat-btn" disabled={off} onClick={() => void answer(false)}>
          Deny
        </button>
        <button type="button" className="chat-btn chat-btn-primary" disabled={off} onClick={() => void answer(true)}>
          Allow
        </button>
      </div>
    </section>
  );
}
