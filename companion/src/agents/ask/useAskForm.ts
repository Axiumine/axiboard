// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Ask screen holds: the choices of the user, what the computer says of them, the agent's actions and the start
// (the desktop's ask-form.ts).

import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import { readAgentsAgain } from '@/agents/api';
import type { Handoffs } from '@/agents/handoff';
import { useConnection } from '@/store/connection';
import type { AgentAction } from '@axiboard/shared/agent-knowledge';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { actionQuestion } from '@axiboard/shared/agents-ask-model';
import { useAskActions, useAskPlace, useBranch, useOnline } from './reads';
import { startAsk } from './start';
import { usePreview } from './usePreview';

export interface AskAsked {
  profileId?: string;
  sessionId?: string;
  projectId?: string;
  actionId?: string;
  text?: Handoffs['ask'];
}

function useChoices(asked: AskAsked) {
  const [picked, setPicked] = useState(asked.profileId);
  // null while the question is the one of the action picked, which follows the project and its branch.
  const [typed, setQuestion] = useState<string | null>(asked.text?.question ?? (asked.actionId ? null : ''));
  const [actionId, setActionId] = useState(asked.actionId);
  const [quick, setQuick] = useState('');
  const [pickedProject, setProjectId] = useState(asked.projectId);
  // With no selected text the question is about the session itself: the agent reads it unless the user says otherwise.
  const [mayRead, setMayRead] = useState(!asked.text?.selection);
  const [readOnly, setReadOnly] = useState(true);
  return { picked, setPicked, typed, setQuestion, actionId, setActionId, quick, setQuick, pickedProject, setProjectId, mayRead, setMayRead, readOnly, setReadOnly };
}

/** The start, sent once: a second tap while it is on its way does nothing. */
function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const onScreen = useRef(true);
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
    };
  }, []);
  const submit = async (start: () => Promise<string | null>): Promise<void> => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      const sessionId = await start();
      if (!sessionId) return;
      await useConnection.getState().refreshLive();
      readAgentsAgain();
      // Left meanwhile: the session is in the lists, and the user stays where they went.
      if (onScreen.current) router.replace({ pathname: '/session/[id]', params: { id: sessionId, tab: 'terminal' } });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { busy, error, submit, clear: () => setError(null) };
}

/** `rows`: every agent; the first stands in for one that is picked and no longer there. */
export function useAskForm(asked: AskAsked, rows: readonly AgentProfileRow[]) {
  const online = useOnline();
  const choices = useChoices(asked);
  const agent = rows.find((one) => one.id === choices.picked) ?? rows[0]!;
  const fromSessionId = asked.sessionId ?? null;
  const { quoted, preview, ...shown } = usePreview(agent.id, asked.text?.selection ?? '', fromSessionId, `${agent.cli} ${agent.model}`);
  const where = useAskPlace(asked.sessionId, choices.pickedProject);
  const actions = useAskActions(agent.id);
  const branch = useBranch(where.place?.projectPath ?? '', where.project);
  const picked = actions.find((one) => one.id === choices.actionId);
  // Whether a text is quoted: only a selected one waits to be masked, so until then there is one.
  const hasSelection = !quoted.isReady || !!quoted.text.trim();
  const question = choices.typed ?? (picked ? actionQuestion(picked.prompt, where.project?.name ?? '', branch, hasSelection) : '');
  const canRead = !!preview?.canRead;
  const start = useSubmit();
  const canAsk = online && !start.busy && !!preview && quoted.isReady && !!question.trim() && !!where.place;
  const submit = (): void => {
    const { place } = where;
    if (!canAsk || !place) return;
    const { mayRead, readOnly, actionId } = choices;
    const ask = { profileId: agent.id, question, selection: quoted.text, fromSessionId, projectId: place.projectId, mayRead: mayRead && canRead, readOnly, ...(actionId ? { actionId } : {}) };
    void start.submit(() => startAsk(ask, place));
  };
  const pickAction = (action: AgentAction): void => {
    choices.setActionId(action.id);
    choices.setQuestion(null);
  };
  const pickQuick = (name: string, words: string): void => {
    choices.setQuick(name);
    choices.setActionId(undefined);
    choices.setQuestion(words);
  };
  // Another agent has actions of its own: what the question says stays, as typed.
  const pickAgent = (id: string): void => {
    choices.setQuestion(question);
    choices.setActionId(undefined);
    choices.setPicked(id);
    // What the computer refused was of the agent left behind.
    start.clear();
  };
  return { ...choices, ...shown, agent, quoted, preview, where, actions, question, canRead, canAsk, busy: start.busy, startError: start.error, submit, pickAction, pickQuick, pickAgent, online, hasSession: !!asked.sessionId, hasSelectionAsked: !!asked.text?.selection };
}

export type AskForm = ReturnType<typeof useAskForm>;
