// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who changed a file: the sessions that wrote it, their agent and pull requests, and "Ask why".
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { whyNotStartable } from '@axiboard/shared/agents-actions-model';
import { changedFileName, editsText, NO_SESSION_CHANGED, WHO_CHANGED_NOTE, whyChangedQuestion } from '@axiboard/shared/agents-quality-checks';
import type { FileSession } from '@axiboard/shared/remote/dto-agents-checks';
import { useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { accepted } from '../../ui/attempt';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, plainText, State, useCopy, type ListRow } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { cliName } from './model';
import { useAgents } from './data';

const linkText = (url: string): string => plainText(url).replace('https://', '');

function whoRow({ title, agent, cli, edits, at }: FileSession): ListRow {
  const detail = [agent?.name, cliName(cli), editsText({ edits }), new Date(at).toLocaleString()].filter(Boolean).join(' · ');
  return { title: plainText(title), detail };
}

/** The dialog of Ask, on that session, with the question written: its own agent where it can still answer. */
function useAskWhy(name: string, agents: readonly AgentProfileRow[]): (row: FileSession) => void {
  const { navigation } = useShell();
  return ({ sessionId, agent }) => {
    const own = agents.find((one) => one.id === agent?.id);
    const gone = !!own && whyNotStartable(own) !== '';
    navigation.open('agents.ask', { focusOn: { from: sessionId, question: whyChangedQuestion(name), ...(agent && !gone ? { agent: agent.id } : {}) } });
  };
}

function Found({ rows, name, focused }: Readonly<{ rows: readonly FileSession[]; name: string; focused: boolean }>): ReactNode {
  const { link, navigation } = useShell();
  const copy = useCopy();
  const store = useLiveSessions();
  const agents = useAgents();
  const ask = useAskWhy(name, agents.data ?? []);
  const [selected, setSelected] = useState<string | null>(null);
  const current = rows.find((row) => row.sessionId === selected) ?? rows[0];
  const open = ({ sessionId }: FileSession): void => navigation.open(store.live[sessionId]?.exited === false ? 'terminal.live' : 'sessions.chat', { sessionId });
  const keys: KeyBinding[] = [];
  if (current?.canAsk && link.has('get-agents')) keys.push({ key: 'a', label: 'ask why', run: () => ask(current) });
  const pulls = current?.pullRequests ?? [];
  if (pulls.length) keys.push({ key: 'y', label: 'copy pull request', run: () => copy(pulls.join('\n')) });
  useKeys(focused, keys);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <List items={rows} keyOf={(row) => row.sessionId} row={whoRow} focused={focused} selected={selected} onSelect={(row) => setSelected(row.sessionId)} onOpen={open} empty={NO_SESSION_CHANGED} />
      {pulls.map((url) => (
        <Message key={url} text={linkText(url)} />
      ))}
    </box>
  );
}

export function WhoView({ target, focused }: ViewProps): ReactNode {
  const { navigation } = useShell();
  const filePath = target.focusOn?.['filePath'] ?? '';
  const name = plainText(changedFileName(filePath));
  const loaded = useLoaded(`who:${filePath}`, async (link) => (filePath ? accepted(await link.request('get-file-sessions', filePath)) : []));
  useKeys(focused, [{ key: 'escape', label: 'back', run: () => navigation.close() }]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`Who changed ${name}`} tone="accent" />
      <Message text={WHO_CHANGED_NOTE} />
      <State of={loaded}>{(rows) => <Found rows={rows} name={name} focused={focused} />}</State>
    </box>
  );
}
