// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The steps of a red proof: the command is read and shown, the user says yes to it, and it runs on the computer.
import { useEffect, useRef, useState } from 'react';

import { askAgents } from '@/agents/api';
import { useConnection } from '@/store/connection';
import type { RedProofPlan, RedProofResult } from '@axiboard/shared/remote/dto-agents-checks';

/** The tests of the project run twice. */
const RUN_TIMEOUT_MS = 3_600_000;

export type ProofStep = { at: 'idle' } | { at: 'reading' } | { at: 'ask'; plan: RedProofPlan } | { at: 'running' } | { at: 'done'; result: RedProofResult };

const cancel = () => void askAgents('cancel-red-proof', []).catch(() => {});

/** The computer's words when it is still running one (src/main/checks/ipc.ts). */
const RUNNING_ALREADY = 'A check is running already.';

/** A run whose answer was lost with the connection, or refused for one going, may still be running on the computer. */
const mayStillRun = (why: string): boolean => why === RUNNING_ALREADY || useConnection.getState().status.state !== 'online';

export function useRedProof(sessionId: string, repository: string) {
  const [step, setStep] = useState<ProofStep>({ at: 'idle' });
  const [error, setError] = useState('');
  const busy = useRef(false);
  const running = useRef(false);
  const [left, setLeft] = useState(false);
  // Leaving the page stops the run.
  useEffect(
    () => () => {
      if (running.current) cancel();
    },
    [],
  );
  const call = async (next: () => Promise<ProofStep>) => {
    if (busy.current) return;
    busy.current = true;
    setError('');
    try {
      setStep(await next());
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      setError(why);
      // Still the run's: leaving the page stops it, and Stop stays at hand.
      if (running.current && mayStillRun(why)) setLeft(true);
      else running.current = false;
      setStep({ at: 'idle' });
    }
    busy.current = false;
  };
  const prepare = () =>
    call(async () => {
      setStep({ at: 'reading' });
      return { at: 'ask', plan: await askAgents('prepare-red-proof', [sessionId, repository], { timeoutMs: 120_000 }) };
    });
  const run = (command: string) =>
    call(async () => {
      setStep({ at: 'running' });
      running.current = true;
      const result = await askAgents('run-red-proof', [sessionId, command, repository], { timeoutMs: RUN_TIMEOUT_MS });
      running.current = false;
      setLeft(false);
      return { at: 'done', result };
    });
  const stop = () => {
    cancel();
    setLeft(false);
    setError('');
  };
  return { step, error, left, prepare, run, stop };
}
