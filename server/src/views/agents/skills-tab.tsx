// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Skills: procedures a session reads when they apply. A proposed one, or a change, is read and then decided.
import type { AgentSkill } from '@axiboard/shared/agent-knowledge';
import { useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, State } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { usePrepared, type Yes } from '../../ui/prepared';
import { ask, CHANGES } from './data';
import { Editor } from './editor';
import { askWords, changeSkill, decideSkill, importSkill, removeSkill, toggleSkill, type SkillWords } from './skills-actions';
import { skillRow } from './skills-model';
import { ReadSkill } from './skills-read';
import type { TabProps } from './tab-props';

type Deps = Parameters<typeof toggleSkill>[0];

/** A skill being written: its id when it is one that exists. */
interface Writing extends SkillWords {
  readonly id?: string;
  readonly body: string;
}

type Open = { readonly read: string } | { readonly write: Writing } | null;

function skillKeys(deps: Deps, skill: AgentSkill, open: (next: Open) => void): KeyBinding[] {
  const read: KeyBinding = { key: 'return', label: skill.proposal ? 'read and decide' : 'read', run: () => open({ read: skill.id }) };
  const edit = async (): Promise<void> => {
    const words = await askWords(deps, skill);
    if (words) open({ write: { ...words, id: skill.id, body: skill.body } });
  };
  return [read, { key: 'space', label: skill.on ? 'turn off' : 'turn on', run: () => void toggleSkill(deps, skill) }, { key: 'e', label: 'edit', run: () => void edit() }, { key: 'delete', label: 'delete', run: () => void removeSkill(deps, skill) }];
}

function decideKeys(deps: Deps, skill: AgentSkill, { close, prepared }: { close: () => void; prepared: Yes }): KeyBinding[] {
  if (!skill.proposal) return [];
  const decide = (accept: boolean) => (): void => void decideSkill(deps, skill, accept).then(close);
  return [
    // It is given to sessions, scripts too: "a" and then Enter.
    { key: 'a', label: 'accept', run: () => prepared.prepare('Accept this skill?', decide(true)) },
    { key: 'r', label: 'reject', run: decide(false) },
  ];
}

/** The accept is of the words that were read: another proposal meanwhile is another request. */
function useAccepting(read: AgentSkill | undefined, focused: boolean): Yes {
  return usePrepared(read ? JSON.stringify([read.id, read.proposal]) : '', focused && read !== undefined);
}

function Skills({ skills, deps, agentId, focused }: Readonly<{ skills: readonly AgentSkill[]; deps: Deps; agentId: string; focused: boolean }>): ReactNode {
  const { projects } = useLiveSessions();
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const current = skills.find((one) => one.id === selected) ?? skills[0];
  const read = open && 'read' in open ? skills.find((one) => one.id === open.read) : undefined;
  const prepared = useAccepting(read, focused);
  const write = async (): Promise<void> => {
    const words = await askWords(deps, { name: '', description: '' });
    if (words) setOpen({ write: { ...words, body: '' } });
  };
  const keys: KeyBinding[] = [
    { key: 'n', label: 'new', run: () => void write() },
    { key: 'i', label: 'import', run: () => void importSkill(deps, agentId, projects) },
  ];
  useKeys(focused && !open, [...keys, ...(current ? skillKeys(deps, current, setOpen) : [])]);
  const close = (): void => setOpen(null);
  if (open && 'write' in open) {
    const { body, ...words } = open.write;
    const save = (text: string): Promise<boolean> => changeSkill(deps, () => ask(deps.link, 'save-agent-skill', agentId, { ...words, body: text }));
    return <Editor title={words.name} initial={body} focused={focused} save={save} close={close} />;
  }
  if (read) return <ReadSkill skill={read} focused={focused} close={close} keys={decideKeys(deps, read, { close, prepared })} prepared={prepared} />;
  return <List items={skills} keyOf={(skill) => skill.id} row={skillRow} focused={focused} onSelect={(skill) => setSelected(skill.id)} filterable empty="No skills. n writes one, i imports one." />;
}

export function SkillsTab({ agent, focused, reload }: TabProps): ReactNode {
  const { link, dialogs } = useShell();
  const loaded = useLoaded(`skills:${agent.id}`, (engine) => ask(engine, 'get-agent-skills', agent.id), CHANGES);
  const deps: Deps = {
    link,
    dialogs,
    reload: () => {
      loaded.reload();
      reload();
    },
  };
  return <State of={loaded}>{(skills) => <Skills skills={skills} deps={deps} agentId={agent.id} focused={focused} />}</State>;
}
