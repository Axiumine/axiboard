// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Ask an agent" in a session's menu (the desktop's ask-session-menu.ts): ask an agent about the session, or put in its
// composer the request to consult one.

import { useRef, useState, type ReactNode } from 'react';

import { useAgentRead, useAgentSend } from '@/agents/api';
import { isStartable, useCanAsk } from '@/agents/ask/reads';
import { openSessionWithWords } from '@/agents/composer';
import { openAsk } from '@/agents/routes';
import { Sheet, type SheetOption } from '@/components/Sheet';
import type { Session } from '@/sessions/model';
import { useCapability } from '@/store/connection';

/** The agents the first sheet names; the Ask screen has the others. */
const MOST = 6;

/** A sheet opened from another waits for that one to be gone. */
const AFTER_SHEET_MS = 350;

type Step = 'ask' | 'consult' | null;

/** Mounted from the first opening: a sheet closes itself before its option runs, so the next step is taken here. */
function AskMenu({ sessionId, step, onStep }: { sessionId: string; step: Step; onStep: (step: Step) => void }) {
  const profiles = useAgentRead('get-agent-profiles', []);
  const canConsult = useCapability('insert-agent-request');
  const { send } = useAgentSend();
  const running = useRef(false);
  const agents = (profiles.data ?? []).filter(isStartable);
  const callable = canConsult ? agents.filter((agent) => agent.callable) : [];

  const consult = async (profileId: string) => {
    if (running.current) return;
    running.current = true;
    const answer = await send('insert-agent-request', [sessionId, profileId, 'copy']);
    running.current = false;
    if (answer) openSessionWithWords(sessionId, answer.text);
  };

  const first: SheetOption[] = [
    ...agents.slice(0, MOST).map((agent) => ({ label: agent.name, onPress: () => openAsk({ sessionId, profileId: agent.id }) })),
    { label: agents.length ? 'Choose another…' : 'Ask an agent…', onPress: () => openAsk({ sessionId }) },
    ...(callable.length ? [{ label: 'Let this session ask…', onPress: () => setTimeout(() => onStep('consult'), AFTER_SHEET_MS) }] : []),
  ];
  const second: SheetOption[] = callable.map((agent) => ({ label: agent.name, onPress: () => void consult(agent.id) }));
  const footer = profiles.loading ? 'Loading…' : (profiles.error?.message ?? (profiles.online ? undefined : 'The computer is not connected.'));
  return (
    <>
      <Sheet visible={step === 'ask'} title="Ask about this session" options={first} footer={footer} onClose={() => onStep(null)} />
      <Sheet visible={step === 'consult'} title="Let this session ask…" options={second} onClose={() => onStep(null)} />
    </>
  );
}

/** The rows it adds to a session's menu, and the dialogs they open; none for a shell. */
export function useAskExtra(session: Session | null): { options: SheetOption[]; dialog: ReactNode } {
  const supported = useCanAsk();
  // The session stays known after its menu closed.
  const [target, setTarget] = useState<string | null>(null);
  const [step, setStep] = useState<Step>(null);
  const open = (sessionId: string) => {
    setTarget(sessionId);
    setStep('ask');
  };
  const options: SheetOption[] = session && supported && session.type !== 'terminal' ? [{ label: 'Ask an agent…', onPress: () => open(session.sessionId) }] : [];
  return { options, dialog: target ? <AskMenu sessionId={target} step={step} onStep={setStep} /> : null };
}
