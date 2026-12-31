// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A change asked of main, on its own: the session rows use it too, and must not take in the agents' pages for it.
import { textIn } from '../../../common/unknown-values';
import { alertOnTarget } from '../../ui/overlay-target';

/** The answer of a change, or null once the user was told why it was not made. */
export async function changing<T extends object>(run: () => Promise<T | { error: string }>): Promise<T | null> {
  try {
    const answer = await run();
    if (!('error' in answer)) return answer;
    alertOnTarget(answer.error);
  } catch (error) {
    alertOnTarget(textIn(error));
  }
  return null;
}
