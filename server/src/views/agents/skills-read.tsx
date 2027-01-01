// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A skill, or the change of it that waits, to read before it is decided on: its text, and the files it brings, one at a
// time.
import type { AgentSkill } from '@axiboard/shared/agent-knowledge';
import { fileSize } from '@axiboard/shared/agents-knowledge-skills';
import { useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { State } from '../../ui/kit';
import type { Yes } from '../../ui/prepared';
import { ask, CHANGES } from './data';
import { Detail } from './detail';
import { asWritten, filesOf, skillText } from './skills-model';

interface FileProps {
  readonly skill: AgentSkill;
  readonly path: string;
  readonly focused: boolean;
  readonly close: () => void;
}

function SkillFile({ skill, path, focused, close }: FileProps): ReactNode {
  useKeys(focused, [{ key: 'escape', label: 'back', run: close }]);
  const loaded = useLoaded(`skill-file:${skill.id}:${path}`, (engine) => ask(engine, 'get-agent-skill-file', skill.id, path, !!skill.proposal?.files), CHANGES);
  return <State of={loaded}>{({ text }) => <Detail title={path} text={asWritten(text)} focused={focused} />}</State>;
}

export interface ReadSkillProps {
  readonly skill: AgentSkill;
  readonly focused: boolean;
  readonly close: () => void;
  readonly keys: readonly KeyBinding[];
  /** The accept that waits for Enter. */
  readonly prepared: Yes;
}

export function ReadSkill({ skill, focused, close, keys, prepared }: ReadSkillProps): ReactNode {
  const { dialogs } = useShell();
  const [file, setFile] = useState<string | null>(null);
  const files = filesOf(skill);
  const pick = async (): Promise<void> => {
    const path = await dialogs.pick({ title: 'Read a file of the skill', choices: files.map(({ path: id, size }) => ({ id, title: id, detail: fileSize(size) })) });
    if (path !== null) setFile(path);
  };
  if (file !== null) return <SkillFile skill={skill} path={file} focused={focused} close={() => setFile(null)} />;
  const own: KeyBinding[] = files.length ? [{ key: 'f', label: 'files', run: () => void pick() }] : [];
  return <Detail title={skill.proposal ? 'Proposed: not used until you accept it' : skill.name} text={skillText(skill)} focused={focused} close={close} keys={[...keys, ...own]} prepared={prepared} />;
}
