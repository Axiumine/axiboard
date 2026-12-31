// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Claude Code asks a permission for, above the composer: the tool, all of what it is for, Deny, Allow and a way
// to the terminal. The main process tells it only when it is certain which call is asked for (asked-permissions.ts);
// while it does not, `children` stands here: the line that leads to the terminal.
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { PermissionCall } from '../../../../shared/src/permission-call';
import { useIpcEvent } from '../../state/useIpcEvent';

/** How often the request is read again: one answered in the terminal may be followed by another. */
const LOOK_MS = 2000;
/** The buttons sleep this long after a request appears: a click already on its way must not answer it. */
const GUARD_MS = 600;

/** The request that waits now, and a way to read it again. */
function useAskedCall(sessionId: string) {
  const [asked, setAsked] = useState<{ of: string; call: PermissionCall | null }>({ of: sessionId, call: null });
  const look = useCallback(() => {
    void window.api
      .getAskedPermission(sessionId)
      .catch(() => null)
      .then((call) => setAsked({ of: sessionId, call: call ?? null }));
  }, [sessionId]);
  useEffect(() => {
    look();
    const timer = window.setInterval(look, LOOK_MS);
    return () => window.clearInterval(timer);
  }, [look]);
  useIpcEvent(window.api.onTerminalNotification, (id) => {
    if (id === sessionId) look();
  });
  return { call: asked.of === sessionId ? asked.call : null, look };
}

/** One request. It is a new one for each call (its key), so its guard starts again. */
function AskCard({ sessionId, call, look, onOpenTerminal }: Readonly<{ sessionId: string; call: PermissionCall; look: () => void; onOpenTerminal: () => void }>) {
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

export function PermissionAsk({ sessionId, onOpenTerminal, children }: Readonly<{ sessionId: string; onOpenTerminal: () => void; children: ReactNode }>) {
  const { call, look } = useAskedCall(sessionId);
  return call ? <AskCard key={call.callId} sessionId={sessionId} call={call} look={look} onOpenTerminal={onOpenTerminal} /> : children;
}
