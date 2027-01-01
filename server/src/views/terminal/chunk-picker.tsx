// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which changes of a proposed diff to accept: each is kept or dropped, and Enter answers with the ones kept. A click
// only selects: nothing is answered by the mouse. The view of a change (views/alerts/changes-view.tsx) draws it.
import type { PendingDiff } from '@axiboard/shared/ide-diffs';
import { basename } from 'node:path';
import { useMemo, useState, type ReactNode } from 'react';
import { messageOf, useKeys, useShell } from '../../ui/hooks';
import { List, type ListRow } from '../../ui/list';
import { Message } from '../../ui/state';
import { useTheme } from '../../ui/theme';
import { answerDiff, chunksOf, composed, type Chunk } from './chunks';

/** Lines of one side of the change under the cursor. */
const SHOWN = 6;

interface Choice {
  /** With the text the changes are chosen of as its new side. */
  readonly shown: PendingDiff;
  readonly chunks: readonly Chunk[];
  readonly dropped: ReadonlySet<number>;
}

/** All kept is that text, none nothing, some the file with those alone. */
function textOf({ shown, chunks, dropped }: Choice): string | null {
  if (dropped.size === chunks.length) return null;
  return dropped.size ? composed(shown, chunks, dropped) : shown.newContent;
}

const rowOf =
  (dropped: ReadonlySet<number>) =>
  ({ chunk, n }: { chunk: Chunk; n: number }): ListRow => ({
    mark: dropped.has(n) ? '✗' : '✓',
    title: `Line ${chunk.at + 1}: −${chunk.removed.length} +${chunk.added.length}`,
    detail: String(chunk.added[0] ?? chunk.removed[0]).trim(),
  });

const side = (sign: string, lines: readonly string[]): string =>
  lines
    .slice(0, SHOWN)
    .map((line) => `${sign} ${line}`)
    .join('\n');

function Preview({ chunk }: Readonly<{ chunk: Chunk | undefined }>): ReactNode {
  const theme = useTheme();
  if (!chunk) return null;
  return (
    <box flexDirection="column" flexShrink={1} overflow="hidden" paddingLeft={1}>
      {chunk.removed.length ? (
        <text fg={theme.danger} wrapMode="none">
          {side('-', chunk.removed)}
        </text>
      ) : null}
      {chunk.added.length ? (
        <text fg={theme.ok} wrapMode="none">
          {side('+', chunk.added)}
        </text>
      ) : null}
    </box>
  );
}

interface ChunkPickerProps {
  readonly diff: PendingDiff;
  /** What is proposed, or what the user made of it. */
  readonly text: string;
  readonly focused: boolean;
  readonly close: () => void;
}

export function ChunkPicker({ diff, text, focused, close }: ChunkPickerProps): ReactNode {
  const { link, dialogs } = useShell();
  const theme = useTheme();
  const shown = useMemo(() => ({ ...diff, newContent: text }), [diff, text]);
  const chunks = useMemo(() => chunksOf(shown), [shown]);
  const [dropped, setDropped] = useState<ReadonlySet<number>>(new Set());
  const [at, setAt] = useState(0);
  const toggle = (): void =>
    setDropped((was) => {
      const next = new Set(was);
      if (!next.delete(at)) next.add(at);
      return next;
    });
  const answer = async (): Promise<void> => {
    try {
      if (!(await answerDiff(link, diff, textOf({ shown, chunks, dropped }))).ok) dialogs.notice('Someone answered this change first.');
    } catch (error) {
      dialogs.notice(messageOf(error), 'error');
    }
    close();
  };
  useKeys(focused, [
    { key: 'escape', label: 'back', run: close },
    ...(chunks.length
      ? [
          { key: 'space', label: 'keep or drop', run: toggle },
          { key: 'return', label: 'answer', run: () => void answer() },
        ]
      : []),
  ]);
  const items = chunks.map((chunk, n) => ({ chunk, n }));
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <text fg={theme.muted} wrapMode="none" truncate>
        {` Changes of ${basename(diff.oldFilePath)} to accept · space keeps or drops · enter answers`}
      </text>
      {chunks.length ? null : <Message text="The changes cannot be told apart here." />}
      <List items={items} keyOf={(item) => String(item.n)} row={rowOf(dropped)} focused={focused} selected={String(at)} onSelect={(item) => setAt(item.n)} />
      <Preview chunk={chunks[at]} />
    </box>
  );
}
