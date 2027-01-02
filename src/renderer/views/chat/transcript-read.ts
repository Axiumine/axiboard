// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reads behind useChatTranscript: what was written since the last one, and
// what came before the oldest entry shown. They say what they got to `Show`.
import { Transcript } from '../../../../shared/src/chat/transcript';
import type { ChatItem } from '../../../../shared/src/chat/transcript';

/** A first look at a conversation: its last entries (all of a long one takes seconds to lay out). */
export const FIRST_ENTRIES = 500;

export type Left = { earlier: number; before: number | undefined };

/** What the reading of one session keeps between reads. */
export interface Follow {
  /** One generation per session: what an older one still reads is dropped. */
  epoch: number;
  current: string | null;
  /** With Claude's thinking, which the chat shows folded. */
  transcript: Transcript;
  cursor: number;
  reading: boolean;
  again: boolean;
  readingEarlier: boolean;
}

export interface Show {
  setItems: (items: ChatItem[]) => void;
  setError: (error: string) => void;
  setLoading: (loading: boolean) => void;
  setLeft: (left: Left) => void;
  setLoadingEarlier: (loading: boolean) => void;
}

type Answer = NonNullable<Awaited<ReturnType<typeof window.api.readSessionTail>>>;

export function newFollow(sessionId: string | null): Follow {
  return {
    epoch: 0,
    current: sessionId,
    transcript: new Transcript({ thinking: true }),
    cursor: 0,
    reading: false,
    again: false,
    readingEarlier: false,
  };
}

/** Another session: everything starts over. */
export function startOver(follow: Follow, show: Show, sessionId: string | null): void {
  follow.epoch++;
  follow.current = sessionId;
  follow.transcript = new Transcript({ thinking: true });
  follow.cursor = 0;
  follow.reading = false;
  follow.again = false;
  follow.readingEarlier = false;
  show.setItems([]);
  show.setError('');
  show.setLeft({ earlier: 0, before: undefined });
  show.setLoadingEarlier(false);
  show.setLoading(!!sessionId);
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** A change came during the read (asked through a call: it is set while the read awaits). */
const askedAgain = (follow: Follow): boolean => follow.again;

/** What one read answered. */
function take(follow: Follow, show: Show, result: Answer, first: boolean): void {
  if (result.error) {
    // A session that has not written its transcript yet has none to read.
    show.setError(result.error === 'Session not found in cache' ? '' : result.error);
    return;
  }
  if (result.reset) {
    // Rewritten, and read again from its start: nothing comes before.
    follow.transcript = new Transcript({ thinking: true });
    show.setLeft({ earlier: 0, before: undefined });
  }
  follow.cursor = result.cursor ?? follow.cursor;
  if (typeof result.earlier === 'number') show.setLeft({ earlier: result.earlier, before: result.before });
  const entries = result.entries || [];
  // Nothing new: the chat stays as it is, instead of being laid out again.
  if (entries.length || result.reset || first) show.setItems(follow.transcript.add(entries));
  show.setError('');
}

/** How many messages come before the first ones shown: counted while they are there already, as it can take the whole file. */
async function findPlace(id: string, show: Show, { cursor, shown, messages }: Answer, live: () => boolean): Promise<void> {
  const place = await window.api.readSessionPlace(id, cursor, shown, messages).catch(() => null);
  if (live() && place && typeof place.earlier === 'number') show.setLeft({ earlier: place.earlier, before: place.before });
}

/** One read, of what comes after the last one; nothing is said once the session is another. */
async function readOnce(follow: Follow, show: Show, id: string, live: () => boolean): Promise<void> {
  try {
    const first = follow.cursor === 0;
    const result = first ? await window.api.readSessionEnd(id, FIRST_ENTRIES) : await window.api.readSessionEntries(id, follow.cursor);
    if (!live()) return;
    if (result) take(follow, show, result, first);
    if (first && result && !result.error && result.before === undefined) void findPlace(id, show, result, live);
  } catch (err) {
    if (!live()) return;
    show.setError(messageOf(err));
  }
  show.setLoading(false);
}

/** Reads what is new: one read at a time, and again when a change came during it. */
export async function readLatest(follow: Follow, show: Show): Promise<void> {
  const id = follow.current;
  if (!id) return;
  if (follow.reading) {
    follow.again = true;
    return;
  }
  follow.reading = true;
  const mine = follow.epoch;
  const live = () => follow.epoch === mine;
  try {
    do {
      follow.again = false;
      await readOnce(follow, show, id, live);
    } while (askedAgain(follow) && live());
  } finally {
    if (live()) follow.reading = false;
  }
}

function addEarlier(into: Transcript, show: Show, result: Answer): void {
  if (result.error) {
    show.setError(result.error);
    return;
  }
  show.setItems(into.prepend(result.entries || []));
  show.setLeft({ earlier: result.earlier ?? 0, before: result.before });
  show.setError('');
}

/** Reads `count` of the entries before `before`. */
export async function readEarlier(follow: Follow, show: Show, before: number | undefined, count: number): Promise<void> {
  const id = follow.current;
  if (!id || before === undefined || follow.readingEarlier) return;
  follow.readingEarlier = true;
  show.setLoadingEarlier(true);
  const mine = follow.epoch;
  const into = follow.transcript;
  try {
    const result = await window.api.readSessionBefore(id, before, count);
    // Left the session, or its transcript was read again from the start meanwhile: what came is dropped.
    if (follow.epoch !== mine || follow.transcript !== into) return;
    if (result) addEarlier(into, show, result);
  } catch (err) {
    if (follow.epoch === mine) show.setError(messageOf(err));
  } finally {
    if (follow.epoch === mine) {
      follow.readingEarlier = false;
      show.setLoadingEarlier(false);
    }
  }
}
