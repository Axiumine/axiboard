// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One question of the learn dialog: prepared and shown first, sent when the user says so, and forgotten when the
// dialog goes. An answer that comes for a question that was left is dropped.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AgentLearnChoice, AgentLearnPreview, AgentLearnRequest, AgentLearnResult } from '../../../common/ipc/agents-learn-api';
import { textIn } from '../../../common/unknown-values';

export type LearnState = { at: 'setup' } | { at: 'preparing' } | { at: 'ready'; request: AgentLearnRequest; preview: AgentLearnPreview } | { at: 'sending'; preview: AgentLearnPreview } | { at: 'result'; jobId: string; result: AgentLearnResult };

export interface LearnJob {
  state: LearnState;
  error: string;
  prepare: (request: AgentLearnRequest) => void;
  /** Sends the question on screen. */
  send: (preview: AgentLearnPreview) => void;
  /** Stops the question and goes back to what is asked. */
  back: () => void;
  /** Makes what was picked of an answer: the agent it went to, or null when main refused. */
  apply: (jobId: string, choice: AgentLearnChoice) => Promise<string | null>;
}

type Answer<T> = T | { error: string };

async function answerOf<T extends object>(run: () => Promise<Answer<T>>): Promise<Answer<T>> {
  try {
    return await run();
  } catch (error) {
    return { error: textIn(error) };
  }
}

const isError = <T extends object>(answer: Answer<T>): answer is { error: string } => 'error' in answer;

interface Turn {
  /** Counts the questions left: an answer of an older one is dropped. */
  turn: { current: number };
  job: { current: string };
  setState: (state: LearnState) => void;
  setError: (error: string) => void;
}

async function prepareJob({ turn, job, setState, setError }: Turn, request: AgentLearnRequest): Promise<void> {
  const mine = turn.current;
  setState({ at: 'preparing' });
  const preview = await answerOf(() => window.api.prepareAgentLearn(request));
  if (mine !== turn.current) {
    // Left while it was read: the dialog never knew its id, so it is forgotten here.
    if (!isError(preview)) void window.api.cancelAgentLearn(preview.jobId);
    return;
  }
  if (isError(preview)) {
    setError(preview.error);
    setState({ at: 'setup' });
    return;
  }
  job.current = preview.jobId;
  setState({ at: 'ready', request, preview });
}

async function sendJob({ turn, setState, setError }: Turn, preview: AgentLearnPreview): Promise<void> {
  const mine = turn.current;
  setState({ at: 'sending', preview });
  const result = await answerOf(() => window.api.sendAgentLearn(preview.jobId));
  if (mine !== turn.current) return;
  if (isError(result)) {
    setError(result.error);
    setState({ at: 'setup' });
  } else setState({ at: 'result', jobId: preview.jobId, result });
}

export function useLearnJob(): LearnJob {
  const [state, setState] = useState<LearnState>({ at: 'setup' });
  const [error, setError] = useState('');
  const turn = useRef(0);
  const job = useRef('');
  const forget = useCallback(() => {
    turn.current += 1;
    if (job.current) void window.api.cancelAgentLearn(job.current);
    job.current = '';
  }, []);
  useEffect(() => forget, [forget]);
  const current: Turn = { turn, job, setState, setError };
  const leave = (): void => {
    forget();
    setError('');
  };
  const prepare = (request: AgentLearnRequest): void => {
    leave();
    void prepareJob(current, request);
  };
  const send = (preview: AgentLearnPreview): void => {
    setError('');
    void sendJob(current, preview);
  };
  const back = (): void => {
    leave();
    setState({ at: 'setup' });
  };
  const apply = async (jobId: string, choice: AgentLearnChoice): Promise<string | null> => {
    setError('');
    const done = await answerOf(() => window.api.applyAgentLearn(jobId, choice));
    if (!isError(done)) return done.profileId;
    setError(done.error);
    return null;
  };
  return { state, error, prepare, send, back, apply };
}
