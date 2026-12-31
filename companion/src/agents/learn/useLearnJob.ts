// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One question of the Learn screen, as the desktop's dialog asks it (learn-job.ts): prepared and shown first, sent when
// the user says so, and forgotten when the screen goes. An answer that comes for a question that was left is dropped.

import { useCallback, useEffect, useRef, useState } from 'react';

import { askAgents, readAgentsAgain } from '@/agents/api';
import type { RequestOptions } from '@/remote/client';
import type { AgentLearnChoice, AgentLearnPreview, AgentLearnRequest, AgentLearnResult } from '@axiboard/shared/remote/dto-agents-learn';

export type LearnState = { at: 'setup' } | { at: 'preparing' } | { at: 'ready'; request: AgentLearnRequest; preview: AgentLearnPreview } | { at: 'sending' } | { at: 'result'; jobId: string; result: AgentLearnResult };

/** Preparing may read a repository; the computer itself stops waiting for an answer after four minutes. */
const PREPARE: RequestOptions = { timeoutMs: 120_000 };
const SEND: RequestOptions = { timeoutMs: 260_000 };

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Forgotten on the computer; when it cannot be reached there is nothing to say. */
function drop(jobId: string): void {
  askAgents('cancel-agent-learn', [jobId]).catch(() => {});
}

export function useLearnJob() {
  const [state, setState] = useState<LearnState>({ at: 'setup' });
  const [error, setError] = useState('');
  // Counts the questions left: an answer of an older one is dropped.
  const turn = useRef(0);
  const job = useRef('');
  const forget = useCallback(() => {
    turn.current += 1;
    if (job.current) drop(job.current);
    job.current = '';
  }, []);
  useEffect(() => forget, [forget]);
  // A second tap while a write is on its way does nothing.
  const busy = useRef(false);
  const [applying, setApplying] = useState(false);
  const leave = () => {
    forget();
    setError('');
  };
  const prepare = async (request: AgentLearnRequest) => {
    leave();
    const mine = turn.current;
    setState({ at: 'preparing' });
    try {
      const preview = await askAgents('prepare-agent-learn', [request], PREPARE);
      // Left while it was read: the screen never knew its id, so it is forgotten here.
      if (mine !== turn.current) return drop(preview.jobId);
      job.current = preview.jobId;
      setState({ at: 'ready', request, preview });
    } catch (failed) {
      if (mine !== turn.current) return;
      setError(messageOf(failed));
      setState({ at: 'setup' });
    }
  };
  const send = async () => {
    // One tap sends it once.
    if (state.at !== 'ready' || busy.current) return;
    busy.current = true;
    const { jobId } = state.preview;
    const mine = turn.current;
    setError('');
    setState({ at: 'sending' });
    try {
      const result = await askAgents('send-agent-learn', [jobId], SEND);
      if (mine === turn.current) setState({ at: 'result', jobId, result });
    } catch (failed) {
      if (mine === turn.current) {
        setError(messageOf(failed));
        setState({ at: 'setup' });
      }
    } finally {
      busy.current = false;
      readAgentsAgain();
    }
  };
  /** Makes what was picked of an answer: the agent it went to, or null when the computer refused. */
  const apply = async (jobId: string, choice: AgentLearnChoice): Promise<string | null> => {
    if (busy.current) return null;
    busy.current = true;
    setApplying(true);
    setError('');
    try {
      return (await askAgents('apply-agent-learn', [jobId, choice])).profileId;
    } catch (failed) {
      setError(messageOf(failed));
      return null;
    } finally {
      busy.current = false;
      setApplying(false);
      readAgentsAgain();
    }
  };
  const back = () => {
    leave();
    setState({ at: 'setup' });
  };
  return { state, error, applying, prepare, send, back, apply };
}

export type LearnJob = ReturnType<typeof useLearnJob>;
