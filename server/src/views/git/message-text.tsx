// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A commit's message as the desktop draws it: its bold, italic and code marks when the settings ask for Markdown, its
// web addresses as links, and everything else as it is written.
import { TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { isLong, LongWords } from '../../ui/long-text';
import { plainText } from '../../ui/plain-text';
import { useTheme } from '../../ui/theme';

export interface Run {
  readonly text: string;
  readonly mark: 'plain' | 'bold' | 'italic' | 'both' | 'code';
}

const STRONG = /(\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|`[^`\n]+`)/;
const SLANT = /((?<![*\w])\*[^*\n]+\*(?!\w))/;

/** A piece that STRONG found, without its marks. */
function strongRun(piece: string): Run {
  if (piece.startsWith('`')) return { text: piece.slice(1, -1), mark: 'code' };
  if (piece.startsWith('***')) return { text: piece.slice(3, -3), mark: 'both' };
  return { text: piece.slice(2, -2), mark: 'bold' };
}

const slanted = (text: string): Run[] => text.split(SLANT).map((piece, at) => (at % 2 ? { text: piece.slice(1, -1), mark: 'italic' } : { text: piece, mark: 'plain' }));

export function messageRuns(text: string): Run[] {
  return text
    .split(STRONG)
    .flatMap((piece, at) => (at % 2 ? [strongRun(piece)] : slanted(piece)))
    .filter((run) => run.text !== '');
}

const ADDRESS = /(https?:\/\/[^\s<>"']+)/;

/** The text, each web address in it a link, as the desktop makes them; `words` says what the rest of it becomes. */
export const linked = (text: string, words: (plain: string, at: number) => ReactNode = (plain) => plain): ReactNode[] =>
  text.split(ADDRESS).map((piece, at) =>
    at % 2 ? (
      <a key={at} href={piece}>
        {piece}
      </a>
    ) : (
      words(piece, at)
    ),
  );

const ATTRIBUTES: Readonly<Record<Run['mark'], number>> = { plain: TextAttributes.NONE, bold: TextAttributes.BOLD, italic: TextAttributes.ITALIC, both: TextAttributes.BOLD | TextAttributes.ITALIC, code: TextAttributes.NONE };

export function MessageText({ text, markdown }: Readonly<{ text: string; markdown: boolean }>): ReactNode {
  const theme = useTheme();
  const written = plainText(text);
  // A very long message is drawn as it is: no marks and no links.
  if (isLong(written)) return <LongWords text={written} color={theme.text} />;
  if (!markdown) return <text fg={theme.text}>{linked(written)}</text>;
  return (
    <text fg={theme.text}>
      {messageRuns(written).map((run, at) => (
        <span key={at} fg={run.mark === 'code' ? theme.accent : theme.text} attributes={ATTRIBUTES[run.mark]}>
          {linked(run.text)}
        </span>
      ))}
    </text>
  );
}
