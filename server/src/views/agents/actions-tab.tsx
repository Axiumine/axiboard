// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Actions: prompts with a name, started from here or from the palette.
import type { AgentAction } from '@axiboard/shared/agent-knowledge';
import { useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, State, type ListRow } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { runAction } from '../../ui/agent-action';
import { attempt } from '../../ui/attempt';
import { unusableAgent } from '../sessions/new-agent';
import { ask, CHANGES } from './data';
import type { AgentDeps } from './list-actions';
import { mayStartSessions } from './model';
import type { TabProps } from './tab-props';

type Deps = Pick<AgentDeps, 'link' | 'dialogs' | 'reload'>;

const actionRow = (action: AgentAction): ListRow => ({ title: action.name, detail: `${action.opens === 'ask' ? 'ask' : 'new session'} · ${action.prompt.replace(/\s+/g, ' ')}` });

async function change(deps: Deps, work: () => Promise<unknown>): Promise<void> {
  await attempt(deps.dialogs, work);
  deps.reload();
}

const OPENS: readonly { id: AgentAction['opens']; title: string }[] = [
  { id: 'ask', title: 'Ask, beside the session' },
  { id: 'session', title: 'A new session' },
];

type Words = Pick<AgentAction, 'name' | 'prompt' | 'opens'>;

/** What the user writes of an action; null when they leave. */
async function askWords({ dialogs }: Deps, was: Words): Promise<Words | null> {
  const name = (await dialogs.prompt({ title: 'Name of the action', initial: was.name }))?.trim();
  if (!name) return null;
  const prompt = (await dialogs.prompt({ title: 'Its prompt', label: '{{selection}}, {{project}} and {{branch}} are filled when it runs', initial: was.prompt, multiline: true }))?.trim();
  if (!prompt) return null;
  const picked = await dialogs.pick({ title: 'In the computer app it opens', choices: OPENS, initial: was.opens });
  const opens = OPENS.find((one) => one.id === picked)?.id;
  return opens ? { name, prompt, opens } : null;
}

const NEW: Words = { name: '', prompt: '', opens: 'ask' };

/** A new action, or other words for one. */
async function write(deps: Deps, agentId: string, was?: AgentAction): Promise<void> {
  const words = await askWords(deps, was ?? NEW);
  if (!words) return;
  const kept = was ? { id: was.id, shortcut: was.shortcut } : {};
  await change(deps, () => ask(deps.link, 'save-agent-action', agentId, { ...kept, ...words }));
}

async function remove(deps: Deps, action: AgentAction): Promise<void> {
  if (!(await deps.dialogs.confirm({ title: 'Delete this action?', text: action.name, yes: 'Delete', danger: true }))) return;
  await change(deps, () => ask(deps.link, 'remove-agent-action', action.id));
}

function actionKeys(deps: Deps, action: AgentAction, { at, count }: { at: number; count: number }): KeyBinding[] {
  const move = (to: number): void => {
    if (to >= 0 && to < count) void change(deps, () => ask(deps.link, 'move-agent-action', action.id, to));
  };
  return [
    { key: 'e', label: 'edit', run: () => void write(deps, action.profileId, action) },
    { key: 'delete', label: 'delete', run: () => void remove(deps, action) },
    { key: 'shift+up', label: 'move', run: () => move(at - 1) },
    { key: 'shift+down', label: 'move', run: () => move(at + 1) },
  ];
}

function Actions({ actions, deps, agent, focused }: Readonly<{ actions: readonly AgentAction[]; deps: Deps; agent: TabProps['agent']; focused: boolean }>): ReactNode {
  const { dialogs, navigation } = useShell();
  const { projects } = useLiveSessions();
  const [selected, setSelected] = useState<string | null>(null);
  const current = actions.find((one) => one.id === selected) ?? actions[0];
  useKeys(focused, [{ key: 'n', label: 'new', run: () => void write(deps, agent.id) }, ...(current ? actionKeys(deps, current, { at: actions.indexOf(current), count: actions.length }) : [])]);
  const open = (action: AgentAction): void => {
    if (mayStartSessions(agent)) void runAction({ dialogs, navigation, projects }, action);
    else dialogs.notice(unusableAgent([agent], agent.id), 'error');
  };
  return <List items={actions} keyOf={(action) => action.id} row={actionRow} focused={focused} onSelect={(action) => setSelected(action.id)} onOpen={open} empty="No actions. n makes one." />;
}

export function ActionsTab({ agent, focused, reload }: TabProps): ReactNode {
  const { link, dialogs } = useShell();
  const loaded = useLoaded(`actions:${agent.id}`, (engine) => ask(engine, 'get-agent-actions', agent.id), CHANGES);
  const deps: Deps = {
    link,
    dialogs,
    reload: () => {
      loaded.reload();
      reload();
    },
  };
  return <State of={loaded}>{(actions) => <Actions actions={actions} deps={deps} agent={agent} focused={focused} />}</State>;
}
