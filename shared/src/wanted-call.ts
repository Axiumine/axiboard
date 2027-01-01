// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The call a conversation is opened at, from the Activity. Codex runs several commands in one call and gives each an id
// of its own, which the messages do not have: then it is the call that was running at that time, the last one made
// before it.
//
// Shared with Axiboard Server (@axiboard/shared): no DOM, no Node.

interface WantedCall {
  id: string;
  /** ISO time of the action. */
  at: string;
}

/** The id of the call to mark, among those of a conversation in their order; none when nothing was called before that time. */
function calledAt(calls: readonly WantedCall[], { id, at }: WantedCall): string | undefined {
  if (calls.some((call) => call.id === id)) return id;
  const time = Date.parse(at);
  return calls.findLast((call) => Date.parse(call.at) <= time)?.id;
}

export type { WantedCall };
export { calledAt };
