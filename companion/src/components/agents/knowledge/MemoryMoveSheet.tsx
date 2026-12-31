// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Move to the repository…": the change a CLAUDE.md or AGENTS.md would get, written only on the user's yes.

import { useState } from 'react';
import { View } from 'react-native';

import { useAgentRead, useAgentRequest } from '@/agents/api';
import { useOnce } from '@/agents/knowledge/hooks';
import { ErrorText, Hint, PrimaryButton, SelectRow } from '@/components/form';
import { DiffLines } from '@/components/git/DiffLines';
import { Sheet } from '@/components/Sheet';
import type { AgentMemory } from '@axiboard/shared/agent-knowledge';
import { MEMORY_WORDS } from '@axiboard/shared/agents-knowledge-memory';
import { lineDiff } from '@axiboard/shared/git-line-diff';
import { ReadState, styles } from './parts';

export function MemoryMoveSheet({ entry, onClose }: { entry: AgentMemory; onClose: () => void }) {
  const [file, setFile] = useState<string | null>(null);
  const read = useAgentRead('get-agent-memory-move', [entry.id, file]);
  const request = useAgentRequest();
  const [writing, once] = useOnce();
  const move = read.data;
  // What was seen goes with the yes: a file that changed meanwhile is refused by the computer.
  const write = () =>
    once(async () => {
      if (move && (await request.run('move-agent-memory', [entry.id, move.file, move.before]))) onClose();
    });
  return (
    <Sheet visible title="Move to the repository" onClose={onClose}>
      <View style={styles.sheet}>
        <Hint>{MEMORY_WORDS.moveNote}</Hint>
        <ReadState read={read}>
          {move ? (
            <>
              <SelectRow title="File" choices={move.targets.map((target) => ({ key: target.file, label: target.label }))} selected={move.file} onSelect={setFile} />
              <Hint mono>{move.file}</Hint>
              <View>
                <DiffLines lines={lineDiff(move.before, move.after)} filename={move.file} style={styles.diff} />
              </View>
            </>
          ) : null}
        </ReadState>
        <ErrorText>{request.error}</ErrorText>
        <PrimaryButton label={MEMORY_WORDS.move} busy={writing} disabled={!move?.file} onPress={() => void write()} />
      </View>
    </Sheet>
  );
}
