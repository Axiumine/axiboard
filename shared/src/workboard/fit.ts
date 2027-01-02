// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// fit.ts — how large the words of a note are when nobody chose: as large as they fit in its square, and down to a least.
// It is reckoned from the words alone, with no measuring, so that every app and the exports draw the same.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { plainText } from './rich';
import type { Rich } from './types';

const LARGEST = 15;
const SMALLEST = 12;
/** The mean width of a letter, as a part of its size, and the height of a line. */
const LETTER = 0.56;
const LINE = 1.4;

/** How many lines a text takes at a size, in a width. */
function linesAt(text: string, size: number, width: number): number {
  const across = Math.max(1, Math.floor(width / (size * LETTER)));
  return text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / across)), 0);
}

const heightAt = (text: string, size: number, width: number): number => linesAt(text, size, width) * size * LINE;

function fitSize(rich: Rich, width: number, height: number): number {
  const text = plainText(rich);
  for (let size = LARGEST; size > SMALLEST; size--) if (heightAt(text, size, width) <= height) return size;
  return SMALLEST;
}

export { LINE, fitSize, heightAt };
