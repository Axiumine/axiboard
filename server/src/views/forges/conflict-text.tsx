// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One conflict in full: what git says of the file, the lines of the target branch, of the common ancestor and of the
// request's branch, side by side where there is room, else one under the other, with the lines around them.
import { CONFLICT_NOTES, CUT_WORDS, NOT_HERE_WORDS } from '@axiboard/shared/pull-conflicts';
import type { ConflictBlock, ConflictFile } from '@axiboard/shared/remote/dto-conflicts';
import type { ReactNode } from 'react';
import { Message, plainText, Scroll } from '../../ui/kit';
import { sourceText } from '../../ui/plain-text';
import { useTheme } from '../../ui/theme';
import { colorOf, type Tone } from '../../ui/tone';
import { useWidth } from '../../ui/use-width';

/** From this many columns on the sides stand beside each other. */
const BESIDE_COLUMNS = 100;

/** One conflict to choose for, or a file that is taken whole (or cannot be resolved here) with all its conflicts. */
export interface ConflictRow {
  readonly key: string;
  readonly file: ConflictFile;
  readonly blocks: readonly ConflictBlock[];
}

function Lines({ lines, tone = 'text' }: Readonly<{ lines: readonly string[]; tone?: Tone }>): ReactNode {
  const theme = useTheme();
  if (!lines.length) return <text fg={theme.muted}>(no lines)</text>;
  return (
    <text fg={colorOf(theme, tone)} wrapMode="char">
      {sourceText(lines.join('\n'))}
    </text>
  );
}

function Side({ label, lines, tone, beside }: Readonly<{ label: string; lines: readonly string[]; tone: Tone; beside: boolean }>): ReactNode {
  const theme = useTheme();
  const size = beside ? { flexGrow: 1, flexShrink: 1, flexBasis: 0, paddingRight: 1 } : { flexShrink: 0 };
  return (
    <box flexDirection="column" {...size}>
      <text fg={colorOf(theme, tone)}>
        <b>{`── ${plainText(label)}`}</b>
      </text>
      <Lines lines={lines} />
    </box>
  );
}

function Block({ block, base, beside }: Readonly<{ block: ConflictBlock; base: string; beside: boolean }>): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="column" flexShrink={0}>
      <text fg={theme.accent}>{`Line ${block.line}`}</text>
      {block.before.length ? <Lines lines={block.before} tone="muted" /> : null}
      <box flexDirection={beside ? 'row' : 'column'} flexShrink={0}>
        <Side label={base} lines={block.ours} tone="ok" beside={beside} />
        {block.base ? <Side label="Common ancestor" lines={block.base} tone="muted" beside={beside} /> : null}
        <Side label="This branch" lines={block.theirs} tone="warning" beside={beside} />
      </box>
      <text fg={theme.muted}>── End of the conflict</text>
      {block.after.length ? <Lines lines={block.after} tone="muted" /> : null}
    </box>
  );
}

/** What stands in the way of a choice, or is left out, in words. */
function notesOf({ file }: ConflictRow): string[] {
  const note = file.note ? [CONFLICT_NOTES[file.note]] : [];
  const cut = file.cut ? [CUT_WORDS] : [];
  const not = file.resolve ? [] : [NOT_HERE_WORDS];
  return [...file.messages.map(plainText), ...note, ...cut, ...not];
}

export function ConflictText({ row, base, focused }: Readonly<{ row: ConflictRow; base: string; focused: boolean }>): ReactNode {
  const { ref, width, measure } = useWidth();
  return (
    <box ref={ref} onSizeChange={measure} flexDirection="column" flexGrow={2} flexShrink={1} flexBasis={0} minHeight={3} border={['top']}>
      <Scroll focused={focused} wrap>
        {notesOf(row).map((note) => (
          <Message key={note} text={note} />
        ))}
        {row.blocks.map((block) => (
          <Block key={block.line} block={block} base={base} beside={width >= BESIDE_COLUMNS} />
        ))}
      </Scroll>
    </box>
  );
}
