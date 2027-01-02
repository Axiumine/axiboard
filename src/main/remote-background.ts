// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's CLI runs in the background, as phones may have it: how many things and since when. Their names
// (background-tasks.ts) are the agent's words and commands: they stay in the tooltip of the computer.
import { fieldsOf, isRecord } from '../common/unknown-values';

export function backgroundForPhones(background: unknown): unknown {
  if (!isRecord(background)) return null;
  const { count, since } = background;
  return { count, since };
}

/** One row of get-session-states. */
export function stateForPhones(state: unknown): unknown {
  const fields = fieldsOf(state);
  return fields['background'] === undefined ? state : { ...fields, background: backgroundForPhones(fields['background']) };
}
