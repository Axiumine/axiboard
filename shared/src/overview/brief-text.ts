// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// brief-text.ts — how a project's brief (CLAUDE.md) begins, in plain words, without the block that Axiboard keeps in it:
// its working rules are the same in every project.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { blocksOf, cutTo } from './plain-text';
import type { BriefSource } from './sources-files';

/** The block that projects.ts writes: one with both its ends, and never across the start of another. */
const MANAGED = /<!-- axiboard:managed -->(?:(?!<!-- axiboard:managed -->)[\s\S])*?<!-- \/axiboard:managed -->/g;

/** More than the tallest card has room for. */
const MOST_LINES = 40;
const MOST_LETTERS = 600;

/** A line for each heading, item and paragraph; none when there is nothing but the block. */
function briefLines(brief: string): BriefSource['lines'] {
  return blocksOf(brief.replace(MANAGED, '\n'))
    .slice(0, MOST_LINES)
    .map(({ kind, text }) => ({
      text: cutTo(kind === 'item' ? `• ${text}` : text, MOST_LETTERS),
      ...(kind === 'heading' && { strong: true }),
    }));
}

export { briefLines };
