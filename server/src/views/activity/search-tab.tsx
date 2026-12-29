// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A search in the actions of the period, the newest first.
import { actionSearch, sinceOf, type ActivityPeriod, type PickedSignal } from '@axiboard/shared/activity-rows';
import { signalName } from '@axiboard/shared/activity-text';
import { useState, type ReactNode } from 'react';
import { useKeys, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { ActionList } from './actions-list';
import { agentKey } from './filters';
import { useActions } from './use-actions';

export interface SearchTabProps {
  readonly projectId: string;
  readonly period: ActivityPeriod;
  readonly focused: boolean;
  readonly signal: PickedSignal | null;
  readonly onSignal: (signal: PickedSignal | null) => void;
  readonly onSession: (sessionId: string) => void;
}

function describe({ text, errorsOnly, agent, signal }: { text: string; errorsOnly: boolean; agent: string; signal: PickedSignal | null }): string {
  const parts = [text ? `“${text}”` : 'Latest actions', errorsOnly ? 'only the errors' : '', agent ? `agent ${agent}` : '', signal ? `signal: ${signalName(signal)}` : ''];
  return parts.filter(Boolean).join(' · ');
}

export function SearchTab({ projectId, period, focused, signal, onSignal, onSession }: SearchTabProps): ReactNode {
  const { dialogs } = useShell();
  const [text, setText] = useState('');
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [agent, setAgent] = useState('');
  // A day does not move while the view is open: a new time each draw would be a new search each draw.
  const [now] = useState(() => Date.now());
  const from = useActions(projectId, actionSearch({ text, errorsOnly, agent, signal, ...(period === 'all' ? {} : { since: sinceOf(period, now) ?? '' }) }));
  const write = async (): Promise<void> => {
    const words = await dialogs.prompt({ title: 'Search the actions', label: 'A command, a file, a tool…', initial: text });
    if (words !== null) setText(words);
  };
  useKeys(focused, [
    { key: 't', label: 'text', run: () => void write() },
    { key: 'e', label: errorsOnly ? 'all actions' : 'errors only', run: () => setErrorsOnly(!errorsOnly) },
    ...(signal ? [{ key: 'x', label: 'every action', run: () => onSignal(null) }] : []),
    ...agentKey(dialogs, { agents: from.agents, value: agent, set: setAgent }),
  ]);
  const filtered = text || errorsOnly || agent || signal;
  return (
    <box flexDirection="column" flexGrow={1}>
      <Message text={describe({ text, errorsOnly, agent, signal })} tone="accent" />
      <ActionList from={from} focused={focused} withSession onSession={onSession} empty={filtered ? 'No action matches.' : 'No action was read in this period.'} />
    </box>
  );
}
