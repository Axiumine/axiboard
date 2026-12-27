// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// OpenCode's question while it waits for the user. Its message is still being
// written, which the viewer otherwise holds back, so it is sent as far as the
// question. The cursor then carries how many of its parts went, in thousandths,
// so that the next reads send none of them twice (an installed phone would show
// them twice): only their results, which replace what they had.
// And the mark that says whether a session's messages changed, so that a read of
// the whole of them for a waiting question is made only when one could be new.
import { fieldsIn, isList } from '../../common/unknown-values';
import type { EntriesSince } from './types';

const PARTS = 1000;

interface Message {
  type: string;
  seq: number;
  time_created: number;
  data: { content?: unknown };
}
interface Entry {
  message: { content: unknown[] };
}

const partsOf = (message: Message): unknown[] => (isList(message.data.content) ? message.data.content : []);

/** How many parts of the message lead to its last question still waiting; 0 when none does. */
function askedUpTo(message: Message): number {
  let upTo = 0;
  partsOf(message).forEach((part, i) => {
    const { type, name, state } = fieldsIn(part);
    if (type === 'tool' && name === 'question' && fieldsIn(state).status === 'running') upTo = i + 1;
  });
  return upTo;
}

const isResult = (entry: Entry): boolean => fieldsIn(entry.message.content[0]).type === 'tool_result';

/** The message with the parts from `from` to `to` only. */
const slice = <M extends Message>(message: M, from: number, to = partsOf(message).length): M => ({ ...message, data: { ...message.data, content: partsOf(message).slice(from, to) } });

/** The entries of a message whose first `sent` parts went already: their results again, then the rest. */
function entriesAfter<M extends Message, E extends Entry>(message: M, sent: number, view: (rows: M[]) => E[]): E[] {
  if (!sent) return view([message]);
  return [...view([slice(message, 0, sent)]).filter(isResult), ...view([slice(message, sent)])];
}

/**
 * The entries of a read, with `held` (the message being written, if any) as far
 * as the question it waits on. `read` gives the messages after a whole message's seq.
 */
export function entriesWithQuestion<M extends Message, E extends Entry>(read: (seq: number) => { messages: M[]; held?: M[]; cursor: number; reset: boolean }, cursor: number, view: (rows: M[]) => E[]): EntriesSince {
  const seq = Math.floor(cursor) || 0;
  const { messages, held = [], cursor: next, reset } = read(seq);
  let sent = !reset && cursor > 0 ? Math.round((cursor - seq) * PARTS) : 0;
  let heldSent = 0;
  const entries: E[] = [];
  for (const message of [...messages, ...held]) {
    // The message sent in part is the first of the agent's after the cursor.
    const from = message.type === 'assistant' ? sent : 0;
    if (from) sent = 0;
    if (!held.includes(message)) {
      entries.push(...entriesAfter(message, from, view));
      continue;
    }
    heldSent = Math.max(from, askedUpTo(message));
    if (heldSent) entries.push(...entriesAfter(slice(message, 0, heldSent), from, view));
  }
  return { entries, cursor: next + heldSent / PARTS, reset };
}

/**
 * A mark that changes whenever a message of a session, or a part of one kept as
 * a row (`hasParts`), is added or written again. `read` runs one SELECT of one
 * row for the session; a question is a part updated in place, which only its time tells.
 */
export function messagesMark(read: (sql: string) => unknown, hasParts: boolean): string {
  return ['session_message', ...(hasParts ? ['session_part'] : [])]
    .map((table) => {
      const { n, at } = fieldsIn(read(`SELECT COUNT(*) AS n, MAX(time_updated) AS at FROM ${table} WHERE session_id = ?`));
      return `${String(n)}:${String(at)}`;
    })
    .join(' ');
}
