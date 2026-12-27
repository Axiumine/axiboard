// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a step of a plan may do that does not simply come back: something is
// deleted, moved, overwritten or published. Whoever wrote the plan says so of
// each step, and is not believed alone: the words of the step and of what it
// asks a session to do are looked through too (risk-words.ts). A step nobody
// said anything of is marked as well. A plan with such a step takes a click
// (plan-proposals.ts).

import { plain } from '../voice/words';
import { saysThat, type Lasting } from './risk-words';

export const KINDS = ['reads', 'adds', 'deletes', 'moves', 'overwrites', 'publishes'] as const;
export type Kind = (typeof KINDS)[number];
export type StepRisk = Lasting | 'unsure';

export const LASTING: readonly Lasting[] = ['deletes', 'moves', 'overwrites', 'publishes'];

/** What to mark a step with: what was said of it, and what its words say. */
export function risksOf(said: readonly Kind[], texts: readonly string[]): StepRisk[] {
  const plainTexts = texts.map(plain);
  const found = LASTING.filter((kind) => said.includes(kind) || plainTexts.some((text) => saysThat(kind, text)));
  return found.length || said.length ? found : ['unsure'];
}
