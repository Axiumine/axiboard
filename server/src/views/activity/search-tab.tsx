// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A search in the actions of the period, the newest first.
import { actionSearch, sinceOf, type ActivityPeriod, type PickedSignal } from '@axiboard/shared/activity-rows';
import { signalName, toolLabel } from '@axiboard/shared/activity-text';
import type { ActivityTool } from '@axiboard/shared/activity-types';
import { useState, type ReactNode } from 'react';
import { useKeys, useShell } from '../../ui/hooks';
import { editableText, plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { ActionList } from './actions-list';
import { agentKey } from './filters';
import { pickTool } from './finds';
import { useActions } from './use-actions';

/** The words and the tool the search asks for: the overview sets them too. */
export interface Found {
  readonly text: string;
  readonly tool: string;
}

export interface SearchTabProps {
  readonly projectId: string;
  readonly tools: readonly ActivityTool[];
  readonly found: Found;
  readonly onFound: (found: Found) => void;
  readonly period: ActivityPeriod;
  readonly focused: boolean;
  readonly signal: PickedSignal | null;
  readonly onSignal: (signal: PickedSignal | null) => void;
  readonly onSession: (sessionId: string) => void;
}

/** What is searched, on the line over the list. A command picked to be searched is a session's text, and may be a whole script. */
function describe({ text, tool, errorsOnly, agent, signal }: Found & { errorsOnly: boolean; agent: string; signal: PickedSignal | null }): string {
  const words = plainText(text).replaceAll('\n', ' ').slice(0, 120);
  const parts = [words ? `“${words}”` : 'Latest actions', tool ? `tool ${toolLabel(tool)}` : '', errorsOnly ? 'only the errors' : '', agent ? `agent ${agent}` : '', signal ? `signal: ${signalName(signal)}` : ''];
  return plainText(parts.filter(Boolean).join(' · '));
}

export function SearchTab({ projectId, tools, found, onFound, period, focused, signal, onSignal, onSession }: SearchTabProps): ReactNode {
  const { dialogs } = useShell();
  const { text, tool } = found;
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [agent, setAgent] = useState('');
  // A day does not move while the view is open: a new time each draw would be a new search each draw.
  const [now] = useState(() => Date.now());
  const since = sinceOf(period, now);
  const from = useActions(projectId, actionSearch({ text, tool, errorsOnly, agent, signal, ...(since ? { since } : {}) }));
  const write = async (): Promise<void> => {
    const words = await dialogs.prompt({ title: 'Search the actions', label: 'A command, a file, a tool…', verb: 'find', initial: editableText(text) });
    if (words !== null) onFound({ ...found, text: words });
  };
  const byTool = async (): Promise<void> => {
    const picked = await pickTool(dialogs, tools, { initial: tool, any: true });
    if (picked !== null) onFound({ ...found, tool: picked });
  };
  useKeys(focused, [
    { key: 't', label: 'text', run: () => void write() },
    { key: 'b', label: 'by tool', run: () => void byTool() },
    { key: 'e', label: errorsOnly ? 'all actions' : 'errors only', run: () => setErrorsOnly(!errorsOnly) },
    ...(signal ? [{ key: 'x', label: 'every action', run: () => onSignal(null) }] : []),
    ...agentKey(dialogs, { agents: from.agents, value: agent, set: setAgent }),
  ]);
  const filtered = text || tool || errorsOnly || agent || signal;
  return (
    <box flexDirection="column" flexGrow={1}>
      <Message text={describe({ text, tool, errorsOnly, agent, signal })} tone="accent" />
      <ActionList projectId={projectId} from={from} focused={focused} withSession onSession={onSession} empty={filtered ? 'No action matches.' : 'No action was read in this period.'} />
    </box>
  );
}
