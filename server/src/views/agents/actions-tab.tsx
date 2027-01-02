// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Actions: prompts with a name, started from here, from the palette or with a key after the prefix.
import type { AgentAction } from '@axiboard/shared/agent-knowledge';
import { ACTIONS_INTRO, deleteActionQuestion } from '@axiboard/shared/agents-actions-text';
import { useContext, useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { List, Message, plainText, State, type ListRow } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { runAction } from '../../ui/agent-action';
import { attempt } from '../../ui/attempt';
import { actionCommand, keyOf, SHORTCUTS } from '../../ui/commands';
import { keyLabel } from '../../ui/key-store';
import { PreferencesContext, usePreference } from '../../ui/preferences';
import { PREFIX } from '../../ui/prefix';
import { unusableAgent } from '../sessions/new-agent';
import { dropActionKey, setActionKey } from './action-keys';
import { ask } from './data';
import type { AgentDeps } from './list-actions';
import { mayStartSessions } from './model';
import { useActions } from './reads';
import type { TabProps } from './tab-props';

type Deps = Pick<AgentDeps, 'link' | 'dialogs' | 'reload'>;

/** With the keys that run it, where one was given. */
function actionRow(action: AgentAction, keys: string): ListRow {
  const detail = [action.opens === 'ask' ? 'ask' : 'new session', keys, action.prompt.replace(/\s+/g, ' ')].filter(Boolean).join(' · ');
  return { title: plainText(action.name), detail: plainText(detail) };
}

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
  const name = (await dialogs.prompt({ title: 'Name of the action', label: 'A short name, such as Review', verb: 'set', initial: was.name }))?.trim();
  if (!name) return null;
  const prompt = (await dialogs.prompt({ title: 'Its prompt', label: '{{selection}}, {{project}} and {{branch}} are filled when it runs', verb: 'set', initial: was.prompt, multiline: true }))?.trim();
  if (!prompt) return null;
  const picked = await dialogs.pick({ title: 'Where it opens', choices: OPENS, initial: was.opens });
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

/** The keys of this terminal: what an action has, how it is given one, and how it lets it go. */
function useActionShortcuts(deps: Deps) {
  const preferences = useContext(PreferencesContext);
  const [prefixKey] = usePreference(PREFIX);
  const [shortcuts] = usePreference(SHORTCUTS);
  return {
    shown: (action: AgentAction): string => {
      const key = keyOf(actionCommand(action.id), shortcuts);
      return key === null ? '' : `${keyLabel(prefixKey)} ${keyLabel(key)}`;
    },
    set: (action: AgentAction): void => void setActionKey(deps, preferences, { action, prefixKey }),
    drop: (action: AgentAction): void => dropActionKey(preferences, action.id),
  };
}

type Shortcut = ReturnType<typeof useActionShortcuts>;

async function remove(deps: Deps, action: AgentAction, shortcut: Shortcut): Promise<void> {
  if (!(await deps.dialogs.confirm({ title: deleteActionQuestion(action.name), text: plainText(action.prompt), yes: 'Delete', danger: true }))) return;
  await change(deps, async () => {
    await ask(deps.link, 'remove-agent-action', action.id);
    shortcut.drop(action);
  });
}

interface Keyed {
  readonly at: number;
  readonly count: number;
  readonly shortcut: Shortcut;
}

function actionKeys(deps: Deps, action: AgentAction, { at, count, shortcut }: Keyed): KeyBinding[] {
  const move = (to: number): void => {
    if (to >= 0 && to < count) void change(deps, () => ask(deps.link, 'move-agent-action', action.id, to));
  };
  return [
    { key: 'e', label: 'edit', run: () => void write(deps, action.profileId, action) },
    { key: 'b', label: 'set its key', run: () => shortcut.set(action) },
    { key: 'delete', label: 'delete', run: () => void remove(deps, action, shortcut) },
    { key: 'shift+up', label: 'move', run: () => move(at - 1) },
    { key: 'shift+down', label: 'move', run: () => move(at + 1) },
  ];
}

function Actions({ actions, deps, agent, focused }: Readonly<{ actions: readonly AgentAction[]; deps: Deps; agent: TabProps['agent']; focused: boolean }>): ReactNode {
  const { dialogs, navigation } = useShell();
  const { projects } = useLiveSessions();
  const [selected, setSelected] = useState<string | null>(null);
  const current = actions.find((one) => one.id === selected) ?? actions[0];
  const shortcut = useActionShortcuts(deps);
  useKeys(focused, [{ key: 'n', label: 'new', run: () => void write(deps, agent.id) }, ...(current ? actionKeys(deps, current, { at: actions.indexOf(current), count: actions.length, shortcut }) : [])]);
  const open = (action: AgentAction): void => {
    if (mayStartSessions(agent)) void runAction({ dialogs, navigation, projects }, action);
    else dialogs.notice(unusableAgent([agent], agent.id), 'error');
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={ACTIONS_INTRO} />
      <List items={actions} keyOf={(action) => action.id} row={(action) => actionRow(action, shortcut.shown(action))} focused={focused} selected={selected} onSelect={(action) => setSelected(action.id)} onOpen={open} empty="No actions. n makes one." />
    </box>
  );
}

export function ActionsTab({ agent, focused, reload }: TabProps): ReactNode {
  const { link, dialogs } = useShell();
  const loaded = useActions(agent.id);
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
