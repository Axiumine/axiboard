// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Move to the repository…": the change a CLAUDE.md or AGENTS.md would get, written only after a yes to what is shown.
import type { AgentMemory } from '@axiboard/shared/agent-knowledge';
import { MEMORY_WORDS } from '@axiboard/shared/agents-knowledge-memory';
import { lineDiff } from '@axiboard/shared/git-line-diff';
import type { AgentMemoryMove } from '@axiboard/shared/remote/dto-agents-knowledge';
import { useState, type ReactNode } from 'react';
import { attempt } from '../../ui/attempt';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, plainText, State } from '../../ui/kit';
import { CHANGES, request } from './data';
import { backFromDiff, Difference } from './difference';
import type { TabProps } from './tab-props';

export interface MoveProps extends Pick<TabProps, 'focused' | 'reload' | 'onDiff'> {
  readonly entry: AgentMemory;
  readonly close: () => void;
}

const labelOf = ({ targets, file }: AgentMemoryMove): string => plainText(targets.find((target) => target.file === file)?.label ?? 'none');

/** What the yes is asked on: the file and the lines as they change. */
const changeOf = ({ file, before, after }: AgentMemoryMove): string => plainText([file, '', ...lineDiff(before, after).map((line) => line.text)].join('\n'));

function useMoveKeys({ entry, reload, close }: MoveProps, move: AgentMemoryMove | undefined, pick: (file: string) => void): KeyBinding[] {
  const { link, dialogs } = useShell();
  if (!move?.file) return [];
  const choose = async (): Promise<void> => {
    const file = await dialogs.pick({ title: 'Which file?', choices: move.targets.map((target) => ({ id: target.file, title: plainText(target.label), detail: plainText(target.file) })), initial: move.file });
    if (file !== null) pick(file);
  };
  const write = async (): Promise<void> => {
    // The focus is on No: a file is written and the entry leaves the memory.
    if (!(await dialogs.confirm({ title: MEMORY_WORDS.move, text: changeOf(move), yes: 'Write', danger: true, allows: true }))) return;
    const done = await attempt(dialogs, () => request(link, 'move-agent-memory', entry.id, move.file, move.before));
    reload();
    if (done) close();
  };
  return [
    { key: 't', label: 'another file', run: () => void choose() },
    { key: 'return', label: 'write…', run: () => void write() },
  ];
}

export function MemoryMove(props: MoveProps): ReactNode {
  const { entry, focused, onDiff, close } = props;
  const [file, setFile] = useState<string | null>(null);
  const loaded = useLoaded(`memory-move:${entry.id}:${file ?? ''}`, (link) => request(link, 'get-agent-memory-move', entry.id, file), CHANGES);
  useKeys(focused, [...useMoveKeys(props, loaded.data, setFile), backFromDiff(close)]);
  return (
    <State of={loaded}>
      {(move) => (
        <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          <Message text={`Move to the repository · File: ${labelOf(move)}`} tone="accent" />
          <Message text={MEMORY_WORDS.moveNote} />
          <Difference path={move.file} before={move.before} after={move.after} focused={focused} onDiff={onDiff} />
        </box>
      )}
    </State>
  );
}
