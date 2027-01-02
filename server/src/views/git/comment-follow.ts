// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When the diff under the comment lines is read anew: the highlight goes with its line, what was picked is let go, and
// an Enter that was on its way does nothing, as it was pressed for the rows that were there.
import { anchorAt, linesOf, place } from '@axiboard/shared/diff-comment-anchor';
import type { ParsedDiff } from '@axiboard/shared/git-diff-model';
import { present } from '@axiboard/shared/present';
import { useRef, useState } from 'react';
import { yesClock } from '../../ui/prepared';
import { lineKey } from './comment-model';

/** How long Enter does nothing once the diff changed by itself, as on a list (ui/use-cursor.ts). */
const MOMENT_MS = 1000;

type Line = ParsedDiff['hunks'][number]['lines'][number];

const numberOf = ({ oldLine, newLine }: Line): number => Number(newLine ?? oldLine);

/** The row of the line that was under the highlight, in the diff as it is now: where it is proved to be, else the nearest like it. */
export function followedKey(was: ParsedDiff, now: ParsedDiff, key: string): string {
  const line = was.hunks.flatMap(linesOf).find((one) => lineKey(one.index) === key);
  if (!line) return key;
  const placed = place(present(anchorAt(was, line.index, line.index), 'line of the diff'), now);
  if (placed) return lineKey(placed.first);
  const alike = now.hunks.flatMap(linesOf).filter((one) => one.kind === line.kind && one.text === line.text);
  const [nearest] = alike.toSorted((a, b) => Math.abs(numberOf(a) - numberOf(line)) - Math.abs(numberOf(b) - numberOf(line)));
  return nearest ? lineKey(nearest.index) : key;
}

interface Followed {
  readonly selected: string;
  readonly setSelected: (key: string) => void;
  readonly hasRange: boolean;
  readonly dropRange: () => void;
}

/** What an Enter finds: 'free', or that the diff just changed under it, 'picked' when lines were picked in the one before. */
export type EnterNow = () => 'free' | 'moved' | 'picked';

export function useFollowing(parsed: ParsedDiff, cursor: Followed): EnterNow {
  const [seen, setSeen] = useState(parsed);
  const moved = useRef({ at: Number.NEGATIVE_INFINITY, wasPicked: false });
  if (seen !== parsed) {
    setSeen(parsed);
    // The same diff read again is no change.
    if (seen.lines.join('\n') !== parsed.lines.join('\n')) {
      moved.current = { at: yesClock.now(), wasPicked: cursor.hasRange };
      cursor.dropRange();
      cursor.setSelected(followedKey(seen, parsed, cursor.selected));
    }
  }
  return () => {
    if (yesClock.now() - moved.current.at >= MOMENT_MS) return 'free';
    return moved.current.wasPicked ? 'picked' : 'moved';
  };
}
