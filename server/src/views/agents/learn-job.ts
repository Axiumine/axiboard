// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One question a model is asked about an agent: prepared and shown first, sent when the user says so, and forgotten
// when the view goes. An answer that comes for a question that was left is dropped.
import type { AgentLearnChoice, AgentLearnPreview, AgentLearnRequest, AgentLearnResult } from '@axiboard/shared/remote/dto-agents-learn';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Link } from '../../link/link';
import { messageOf, useShell } from '../../ui/hooks';
import { accepted } from '../../ui/attempt';

type LearnState = { readonly at: 'setup' } | { readonly at: 'preparing' } | { readonly at: 'ready'; readonly request: AgentLearnRequest; readonly preview: AgentLearnPreview } | { readonly at: 'sending' } | { readonly at: 'result'; readonly jobId: string; readonly result: AgentLearnResult };

export interface LearnJob {
  readonly state: LearnState;
  /** Why the last step was refused, in the computer's words. */
  readonly error: string;
  readonly prepare: (request: AgentLearnRequest) => void;
  /** Sends the question on screen. */
  readonly send: (preview: AgentLearnPreview) => void;
  /** Stops the question and goes back to what is asked. */
  readonly back: () => void;
  /** Makes what was picked of an answer: the agent it went to, or null when it was refused. */
  readonly apply: (jobId: string, choice: AgentLearnChoice) => Promise<string | null>;
}

type Answer<T> = { readonly value: T } | { readonly error: string };

async function answerOf<T>(run: () => Promise<T>): Promise<Answer<T>> {
  try {
    return { value: await run() };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

interface Turn {
  readonly link: Link;
  /** Counts the questions left: an answer of an older one is dropped. */
  readonly turn: { current: number };
  readonly job: { current: string };
  readonly setState: (state: LearnState) => void;
  readonly setError: (error: string) => void;
}

/** A question nobody waits for is stopped and forgotten; one already gone is fine. */
function cancel(link: Link, jobId: string): void {
  void link.request('cancel-agent-learn', jobId).catch(() => undefined);
}

async function prepareJob({ link, turn, job, setState, setError }: Turn, request: AgentLearnRequest): Promise<void> {
  const mine = turn.current;
  setState({ at: 'preparing' });
  const answer = await answerOf(async () => accepted(await link.request('prepare-agent-learn', request)));
  if (mine !== turn.current) {
    // Left while it was read: the view never knew its id, so it is forgotten here.
    if ('value' in answer) cancel(link, answer.value.jobId);
    return;
  }
  if ('error' in answer) {
    setError(answer.error);
    setState({ at: 'setup' });
    return;
  }
  job.current = answer.value.jobId;
  setState({ at: 'ready', request, preview: answer.value });
}

async function sendJob({ link, turn, setState, setError }: Turn, { jobId }: AgentLearnPreview): Promise<void> {
  const mine = turn.current;
  setState({ at: 'sending' });
  const answer = await answerOf(async () => accepted(await link.request('send-agent-learn', jobId)));
  if (mine !== turn.current) return;
  if ('error' in answer) {
    setError(answer.error);
    setState({ at: 'setup' });
  } else setState({ at: 'result', jobId, result: answer.value });
}

export function useLearnJob(): LearnJob {
  const { link } = useShell();
  const [state, setState] = useState<LearnState>({ at: 'setup' });
  const [error, setError] = useState('');
  const turn = useRef(0);
  const job = useRef('');
  const forget = useCallback(() => {
    turn.current += 1;
    if (job.current) cancel(link, job.current);
    job.current = '';
  }, [link]);
  useEffect(() => forget, [forget]);
  const current: Turn = { link, turn, job, setState, setError };
  const leave = (): void => {
    forget();
    setError('');
  };
  const apply = async (jobId: string, choice: AgentLearnChoice): Promise<string | null> => {
    setError('');
    const answer = await answerOf(async () => accepted(await link.request('apply-agent-learn', jobId, choice)));
    if ('value' in answer) return answer.value.profileId;
    setError(answer.error);
    return null;
  };
  return {
    state,
    error,
    apply,
    prepare: (request) => {
      leave();
      void prepareJob(current, request);
    },
    send: (preview) => {
      setError('');
      void sendJob(current, preview);
    },
    back: () => {
      leave();
      setState({ at: 'setup' });
    },
  };
}
