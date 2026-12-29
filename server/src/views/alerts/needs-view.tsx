// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Needs you": everything that waits for the user, from every project, in one list.
import type { ReactNode } from 'react';
import { useState } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, State } from '../../ui/kit';
import { attempt, useEvery, useNow } from '../attempt';
import { needKey, needPlace, needRow, needs, type Need, type Waiting } from './model';

const QUESTIONS_MS = 5000;

/** The three reads that make the list, as one. */
function useWaiting() {
  const loaded = useLoaded<Waiting>(
    'needs',
    async (link) => {
      const [confirmations, alerts, questions] = await Promise.all([link.request('get-confirmations'), link.request('get-session-alerts'), link.has('get-open-questions') ? link.request('get-open-questions') : []]);
      return { confirmations, alerts, questions };
    },
    ['confirmations-changed', 'session-alert', 'session-alert-cleared'],
  );
  // No event tells of an open question.
  useEvery(QUESTIONS_MS, loaded.reload);
  return loaded;
}

export function NeedsView({ focused }: ViewProps): ReactNode {
  const { link, navigation, dialogs } = useShell();
  const waiting = useWaiting();
  const now = useNow();
  const [selected, setSelected] = useState<Need | null>(null);
  const open = (need: Need): void => {
    const { view, target } = needPlace(need);
    navigation.open(view, target);
  };
  const keys: KeyBinding[] = [];
  if (selected?.kind === 'question') {
    const { callId } = selected.question;
    keys.push({ key: 'x', label: 'dismiss', run: () => void attempt(dialogs, () => link.request('dismiss-open-question', callId)).then(() => waiting.reload()) });
  }
  useKeys(focused, keys);
  return <State of={waiting}>{(data) => <List items={needs(data)} keyOf={needKey} row={(need) => needRow(need, now)} focused={focused} onSelect={setSelected} onOpen={open} empty="Nothing waits for you." />}</State>;
}
