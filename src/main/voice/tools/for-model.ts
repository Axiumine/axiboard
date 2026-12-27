// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app reads, made short for a model with little room: references in
// the place of ids, no folders, nothing that says nothing, and no text longer
// than it can use.

import { isList, isRecord } from '../../../common/unknown-values';
import type { RefKind, VoiceConversation } from '../conversation';

/** The longest text of a list, of a message and of a file. */
export const LINE = 200;

/** The ids the model gets a reference for, under the name it knows them by. */
const REFS = new Map<string, RefKind>([
  ['sessionId', 'session'],
  ['projectId', 'project'],
]);
/** What it cannot say aloud, and has no use for. */
const LEFT_OUT = new Set(['id', 'folder', 'root', 'folders', 'defaultFolder', 'tracks', 'launchedBy', 'cwd', 'claims', 'account', 'trackId']);

const isEmpty = (value: unknown): boolean => value === null || value === undefined || value === false || value === '';

/** The beginning of a text, on one line. */
export function cut(text: string, max: number): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max)}…` : line;
}

/** The beginning and the end of a text: what an agent says last is at the end. */
export function cutMiddle(text: string, max: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  const half = Math.floor(max / 2);
  return `${trimmed.slice(0, half)} […] ${trimmed.slice(-half)}`;
}

export function forModel(value: unknown, conversation: VoiceConversation): unknown {
  if (typeof value === 'string') return cut(value, LINE);
  if (isList(value)) return value.map((one) => forModel(one, conversation));
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, one]) => !LEFT_OUT.has(key) && !isEmpty(one))
      .map(([key, one]) => {
        const kind = REFS.get(key);
        return kind ? [`${kind}Ref`, conversation.refOf({ kind, id: String(one) })] : [key, forModel(one, conversation)];
      }),
  );
}
