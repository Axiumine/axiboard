// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Staging from the phone: the model is shared/src/git-staging.ts; here are the colours of its letters, and the menu of
// a long press.

import type { ParsedDiff } from '@axiboard/shared/git-diff-model';
import { lineMenu as sharedLineMenu, type LineMenuEntry, type Picked, type Side } from '@axiboard/shared/git-staging';
import { colors } from '@/theme';

export { diffRows, hunkPick, isConflicted, isStaged, isUnstaged, linesLabel, NO_PICKS, pathsToStage, pickedLines, sectionPaths, sideLetter, stageOutcome, stageVerb, stagingSections, toggleHunk, toggleLine, wholeFileOnlyReason } from '@axiboard/shared/git-staging';
export type { DiffRow, HunkPick, Section, SectionKey, StageOutcome } from '@axiboard/shared/git-staging';
export type { LineMenuEntry, Picked, Side };

const LETTER_COLORS: Record<string, string> = {
  M: colors.attention,
  T: colors.attention,
  A: colors.running,
  U: colors.running,
  D: colors.danger,
  R: colors.accent,
  C: colors.accent,
  '!': colors.danger,
};

export const letterColor = (letter: string) => LETTER_COLORS[letter] ?? colors.textDim;

export function lineMenu(parsed: ParsedDiff, picked: Picked, index: number, hunk: number, side: Side): LineMenuEntry[] {
  return sharedLineMenu(parsed, { picked, index, hunk, side });
}
