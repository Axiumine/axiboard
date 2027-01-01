// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which changes of a proposed diff to accept: each is kept or dropped, and Enter answers with the ones kept. A click
// only selects: nothing is answered by the mouse.
import type { PendingDiff } from '@axiboard/shared/ide-diffs';
import { basename } from 'node:path';
import { useMemo, useState, type ReactNode } from 'react';
import type { Link } from '../../link/link';
import { messageOf, useKeys, useShell } from '../../ui/hooks';
import { List, type ListRow } from '../../ui/list';
import { Message } from '../../ui/state';
import { useTheme } from '../../ui/theme';
import { chunksOf, composed, type Chunk } from './chunks';

/** Lines of one side of the change under the cursor. */
const SHOWN = 6;

interface Choice {
  readonly diff: PendingDiff;
  readonly chunks: readonly Chunk[];
  readonly dropped: ReadonlySet<number>;
}

/** All kept is an accept, none a reject, some the file with those alone. */
function send(link: Link, { diff, chunks, dropped }: Choice): Promise<{ ok: boolean }> {
  const { sessionId, diffId } = diff;
  if (dropped.size === chunks.length) return link.request('mcp-diff-response', sessionId, diffId, 'reject');
  if (!dropped.size) return link.request('mcp-diff-response', sessionId, diffId, 'accept');
  return link.request('mcp-diff-accept-edited', sessionId, diffId, composed(diff, chunks, dropped));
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
  readonly focused: boolean;
  readonly close: () => void;
}

export function ChunkPicker({ diff, focused, close }: ChunkPickerProps): ReactNode {
  const { link, dialogs } = useShell();
  const theme = useTheme();
  const chunks = useMemo(() => chunksOf(diff), [diff]);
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
      if (!(await send(link, { diff, chunks, dropped })).ok) dialogs.notice('Someone answered this change first.');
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
