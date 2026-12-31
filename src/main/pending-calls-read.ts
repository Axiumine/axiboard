// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tool calls at the end of a session's transcript that have no result yet, read on the transcript worker
// (transcript-ops.ts): one of them is what Claude Code asks a permission for (asked-permissions.ts).
import type { PendingCall } from '../../shared/src/permission-call';
import { Transcript, type ChatItem } from '../../shared/src/chat/transcript';
import { fieldsIn } from '../common/unknown-values';
import { readFromEnd, type TranscriptHarness } from './transcript-reader';

/** What the user wrote ends the turn before it: a call of that turn waits for nothing. */
const startsTurn = ({ kind }: ChatItem): boolean => kind === 'user' || kind === 'command';

// A subagent's lines are no part of the session's conversation, and Transcript keeps them.
const itemsOf = (entries: unknown[]): ChatItem[] => new Transcript().add(entries.filter((entry) => !fieldsIn(entry).isSidechain));

function pendingIn(items: readonly ChatItem[]): PendingCall[] {
  const turn = items.slice(items.findLastIndex(startsTurn) + 1);
  return turn.flatMap((item) => (item.kind === 'tool' && item.result === undefined ? [{ id: item.id, name: item.name, input: item.input }] : []));
}

/** A long turn is not read back to its start: what waits is among the last things it did. */
const ENOUGH_ITEMS = 50;

/** Those of the turn in progress, in the order they were made. */
async function readPendingCalls(harness: TranscriptHarness, row: unknown): Promise<PendingCall[]> {
  const enough = (entries: unknown[]): PendingCall[] | undefined => {
    const items = itemsOf(harness.toViewerEntries(entries));
    return items.length >= ENOUGH_ITEMS || items.some(startsTurn) ? pendingIn(items) : undefined;
  };
  return readFromEnd(harness.transcriptPath(row), enough, (entries) => pendingIn(itemsOf(harness.toViewerEntries(entries))), false);
}

export { readPendingCalls };
