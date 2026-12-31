// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Texts passed from one screen to another, in memory alone and never in an address: put before going there, cleared
// once read, and all of them when another computer comes in use.

import { useEffect, useState } from 'react';
import { create } from 'zustand';

import type { AgentSkillDraft } from '@axiboard/shared/agent-knowledge';
import type { AgentDraft } from '@axiboard/shared/agent-profile';
import type { TrialCaseDraft } from '@axiboard/shared/agent-trials';

export type Handoffs = {
  /** What is asked about: the text selected in a session, and a question already written. */
  ask: { question?: string; selection?: string };
  /** The description of an agent to make, or the title of the phase whose lessons are drawn. */
  learn: { description?: string; phaseTitle?: string };
  duel: { title: string; prompt: string };
  whoChanged: { filePath: string };
  handOver: { itemText: string };
  /** The first message of New session. */
  newSession: string;
  /** What a model proposed, to correct before it is saved: a new agent's, a skill's, a trial's. */
  agentDraft: AgentDraft;
  skillDraft: { profileId: string; draft: AgentSkillDraft };
  trialDraft: { profileId: string; draft: TrialCaseDraft };
};

const useWaiting = create<Partial<Handoffs>>(() => ({}));

export function putHandoff<K extends keyof Handoffs>(key: K, value: Handoffs[K]): void {
  useWaiting.setState({ [key]: value });
}

/** All that waits, cleared: what goes with a window of its own that opens a screen of the main one. */
export function takeAllHandoffs(): Partial<Handoffs> {
  const all = useWaiting.getState();
  useWaiting.setState({}, true);
  return all;
}

export function putHandoffs(all: Partial<Handoffs>): void {
  useWaiting.setState(all);
}

/** Reads and clears, for code that is not a screen. */
export function takeHandoff<K extends keyof Handoffs>(key: K): Handoffs[K] | undefined {
  const value = useWaiting.getState()[key] as Handoffs[K] | undefined;
  if (value !== undefined) useWaiting.setState({ [key]: undefined });
  return value;
}

export function clearHandoffs(): void {
  useWaiting.setState({}, true);
}

/** What was put for this screen, there from its first draw (a useState may start from it) and cleared from the store. */
export function useHandoff<K extends keyof Handoffs>(key: K): Handoffs[K] | undefined {
  const waiting = useWaiting((state) => state[key]) as Handoffs[K] | undefined;
  const [got, setGot] = useState(waiting);
  if (waiting !== undefined && waiting !== got) setGot(() => waiting);
  useEffect(() => {
    if (waiting !== undefined) useWaiting.setState({ [key]: undefined });
  }, [key, waiting]);
  return got;
}
