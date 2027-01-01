// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Import…: the skills found on this computer and in a project, with what was noticed in each, several copied at once.
import type { AgentImportableSkill } from '@axiboard/shared/agent-knowledge';
import { foundFilesText, SKILL_WORDS } from '@axiboard/shared/agents-knowledge-skills';
import { useState, type ReactNode } from 'react';
import { attempt } from '../../ui/attempt';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, plainText, State, type ListRow } from '../../ui/kit';
import { useBusy } from '../attempt';
import { ask, CHANGES } from './data';

export interface ImportProps {
  readonly agentId: string;
  /** The project to look in too; null for this computer alone. */
  readonly projectId: string | null;
  readonly focused: boolean;
  /** Back to the skills, which are read again. */
  readonly close: () => void;
}

function foundRow(skill: AgentImportableSkill, ticked: boolean): ListRow {
  const detail = skill.warnings.length ? `check: ${skill.warnings.join(', ')}` : skill.description;
  return { title: plainText(skill.name), detail: plainText(detail), mark: ticked ? '[x]' : '[ ]', tone: skill.warnings.length ? 'warning' : 'muted' };
}

/** Where it is and what it brings, of the one the cursor is on. */
const aboutOf = (skill: AgentImportableSkill): string => plainText([`${skill.source} · ${skill.path}`, foundFilesText(skill), ...skill.warnings].filter(Boolean).join('\n'));

function useImport({ agentId, close }: ImportProps, paths: readonly string[]): () => void {
  const { link, dialogs } = useShell();
  const { run } = useBusy();
  const send = async (): Promise<void> => {
    if (!paths.length) {
      dialogs.notice('Tick the skills to copy: space ticks one');
      return;
    }
    if (await attempt(dialogs, () => ask(link, 'import-agent-skills', agentId, [...paths]))) close();
  };
  return () => void run(send);
}

function Found(props: ImportProps & { readonly found: readonly AgentImportableSkill[] }): ReactNode {
  const { focused, found } = props;
  const [ticked, setTicked] = useState<readonly string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const paths = ticked.filter((path) => found.some((skill) => skill.path === path));
  const current = found.find((one) => one.path === selected) ?? found[0];
  const send = useImport(props, paths);
  const toggle = (path: string): void => setTicked((now) => (now.includes(path) ? now.filter((one) => one !== path) : [...now, path]));
  useKeys(focused, current ? [{ key: 'space', label: 'tick', run: () => toggle(current.path) }] : []);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`Import skills · ${paths.length} ticked · enter imports them`} tone="accent" />
      <List items={found} keyOf={(skill) => skill.path} row={(skill) => foundRow(skill, paths.includes(skill.path))} focused={focused} onSelect={(skill) => setSelected(skill.path)} onOpen={send} empty={SKILL_WORDS.noneFound} />
      {current ? <Message text={aboutOf(current)} /> : null}
      <Message text={SKILL_WORDS.importNote} />
    </box>
  );
}

export function SkillImport(props: ImportProps): ReactNode {
  const { projectId, focused, close } = props;
  const loaded = useLoaded(`importable:${projectId ?? ''}`, (link) => ask(link, 'get-importable-skills', projectId), CHANGES);
  useKeys(focused, [{ key: 'escape', label: 'back', run: close }]);
  return <State of={loaded}>{(found) => <Found {...props} found={found} />}</State>;
}
