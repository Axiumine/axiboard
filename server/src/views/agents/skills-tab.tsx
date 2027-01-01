// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Skills: procedures a session reads when they apply. A proposed one, or a change, is read and then decided.
import type { AgentSkill } from '@axiboard/shared/agent-knowledge';
import { useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { List, Message, State } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { ask } from './data';
import { Editor } from './editor';
import { useLearnKeys } from './learn-keys';
import { useSkills } from './reads';
import { SkillImport } from './skill-import';
import { askPlace, askWords, changeSkill, decideSkill, removeSkill, toggleSkill, type SkillWords } from './skills-actions';
import { skillRow } from './skills-model';
import { ReadSkill } from './skills-read';
import type { TabProps } from './tab-props';

type Deps = Parameters<typeof toggleSkill>[0];

/** A skill being written: its id when it is one that exists. */
interface Writing extends SkillWords {
  readonly id?: string;
  readonly body: string;
}

type Open = { readonly read: string } | { readonly write: Writing } | { readonly from: string | null } | null;

function skillKeys(deps: Deps, skill: AgentSkill, open: (next: Open) => void): KeyBinding[] {
  const read: KeyBinding = { key: 'return', label: skill.proposal ? 'read and decide' : 'read', run: () => open({ read: skill.id }) };
  const edit = async (): Promise<void> => {
    const words = await askWords(deps, skill);
    if (words) open({ write: { ...words, id: skill.id, body: skill.body } });
  };
  return [read, { key: 'space', label: skill.on ? 'turn off' : 'turn on', run: () => void toggleSkill(deps, skill) }, { key: 'e', label: 'edit', run: () => void edit() }, { key: 'delete', label: 'delete', run: () => void removeSkill(deps, skill) }];
}

function decideKeys(deps: Deps, skill: AgentSkill, close: () => void): KeyBinding[] {
  const { id, proposal } = skill;
  if (!proposal) return [];
  const answer = async (accept: boolean): Promise<void> => {
    if (await decideSkill(deps, { id, proposal }, accept)) close();
  };
  const decide = (accept: boolean) => (): void => void answer(accept);
  return [
    { key: 'a', label: 'accept', run: decide(true) },
    { key: 'r', label: 'reject', run: decide(false) },
  ];
}

function useStartKeys(deps: Deps, open: (next: Open) => void): KeyBinding[] {
  const { projects } = useLiveSessions();
  const write = async (): Promise<void> => {
    const words = await askWords(deps, { name: '', description: '' });
    if (words) open({ write: { ...words, body: '' } });
  };
  const look = async (): Promise<void> => {
    const where = await askPlace(deps, projects);
    if (where !== null) open({ from: where || null });
  };
  return [
    { key: 'n', label: 'new', run: () => void write() },
    { key: 'i', label: 'import', run: () => void look() },
  ];
}

interface SkillsProps extends Pick<TabProps, 'agent' | 'focused' | 'onDiff'> {
  readonly skills: readonly AgentSkill[];
  readonly deps: Deps;
}

/** What is open over the list; the list when the skill it was of is gone. */
function Opened({ shown, close, ...props }: SkillsProps & { readonly shown: NonNullable<Open>; readonly close: () => void }): ReactNode {
  const { agent, skills, deps, focused, onDiff } = props;
  if ('from' in shown) {
    const back = (): void => {
      deps.reload();
      close();
    };
    return <SkillImport agentId={agent.id} projectId={shown.from} focused={focused} close={back} />;
  }
  if ('write' in shown) {
    const { body, ...words } = shown.write;
    const save = (text: string): Promise<boolean> => changeSkill(deps, () => ask(deps.link, 'save-agent-skill', agent.id, { ...words, body: text }));
    return <Editor title={words.name} initial={body} focused={focused} save={save} close={close} />;
  }
  const skill = skills.find((one) => one.id === shown.read);
  return skill ? <ReadSkill skill={skill} focused={focused} onDiff={onDiff} close={close} keys={decideKeys(deps, skill, close)} /> : <Gone focused={focused} close={close} />;
}

function Gone({ focused, close }: Readonly<{ focused: boolean; close: () => void }>): ReactNode {
  useKeys(focused, [{ key: 'escape', label: 'back', run: close }]);
  return <Message text="That skill is no longer there. esc goes back." />;
}

function Skills(props: SkillsProps): ReactNode {
  const { agent, skills, deps, focused } = props;
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const current = skills.find((one) => one.id === selected) ?? skills[0];
  const start = useStartKeys(deps, setOpen);
  const learn = useLearnKeys([{ key: 'l', label: 'from a session…', focusOn: { mode: 'session', what: 'skill', profileId: agent.id } }]);
  useKeys(focused && !open, [...start, ...learn, ...(current ? skillKeys(deps, current, setOpen) : [])]);
  if (open) return <Opened {...props} shown={open} close={() => setOpen(null)} />;
  // Claude Code runs a skill of the agent as a command of its own.
  const command = (skill: AgentSkill): string => (agent.cli === 'claude' ? `/${agent.slug}:${skill.name}` : '');
  return <List items={skills} keyOf={(skill) => skill.id} row={(skill) => skillRow(skill, command(skill))} focused={focused} selected={selected} onSelect={(skill) => setSelected(skill.id)} filterable empty="No skills. n writes one, i imports one." />;
}

export function SkillsTab({ agent, focused, reload, onDiff }: TabProps): ReactNode {
  const { link, dialogs } = useShell();
  const loaded = useSkills(agent.id);
  const deps: Deps = {
    link,
    dialogs,
    reload: () => {
      loaded.reload();
      reload();
    },
  };
  return <State of={loaded}>{(skills) => <Skills skills={skills} deps={deps} agent={agent} focused={focused} onDiff={onDiff} />}</State>;
}
