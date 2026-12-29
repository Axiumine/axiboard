// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Follows a session's transcript: its last entries once, then what was written since, whenever the sessions changed.
import { Transcript, type ChatItem } from '@axiboard/shared/chat/transcript';
import type { SessionRead } from '@axiboard/shared/remote/dto-files';
import { useEffect, useRef, useState } from 'react';
import { messageOf, useEngineEvent, useShell } from '../../ui/hooks';
import type { Link } from '../../link/link';

/** A first look at a conversation: its last entries. */
export const FIRST_ENTRIES = 500;

export interface Reading {
  readonly items: readonly ChatItem[];
  readonly error: string;
  readonly loading: boolean;
  /** How many messages come before the ones read, and where they end. */
  readonly earlier: number;
  readonly before: number | undefined;
}

const EMPTY: Reading = { items: [], error: '', loading: true, earlier: 0, before: undefined };

/** What one session's reading keeps: another session id starts a new one. */
function newReader(sessionId: string) {
  return { sessionId, live: true, transcript: new Transcript({ thinking: true }), cursor: 0, busy: false, again: false };
}

type Reader = ReturnType<typeof newReader>;

/** A session that has not written its transcript yet has none to read. */
const problemOf = (error: string): string => (error === 'Session not found in cache' ? '' : error);

/** What an answer says of the messages before the ones read; nothing when it says nothing. */
function earlierOf({ earlier, before, reset }: SessionRead): Partial<Pick<Reading, 'earlier' | 'before'>> {
  if (typeof earlier === 'number') return { earlier, before };
  return reset ? { earlier: 0, before: undefined } : {};
}

/** What one answer of the computer changes of what is shown. */
function taken(reader: Reader, result: SessionRead, first: boolean, was: Reading): Reading {
  if (result.error) return { ...was, loading: false, error: problemOf(result.error) };
  if (result.reset) reader.transcript = new Transcript({ thinking: true });
  reader.cursor = result.cursor ?? reader.cursor;
  const entries = result.entries ?? [];
  const items = entries.length || result.reset || first ? reader.transcript.add(entries) : was.items;
  const left = earlierOf(result);
  return { ...was, ...left, items, loading: false, error: '' };
}

async function readOnce(link: Link, reader: Reader, show: (change: (was: Reading) => Reading) => void): Promise<void> {
  const first = reader.cursor === 0;
  try {
    const result = first && link.has('read-session-tail') ? await link.request('read-session-tail', reader.sessionId, FIRST_ENTRIES) : await link.request('read-session-entries', reader.sessionId, reader.cursor);
    if (reader.live) show((was) => taken(reader, result, first, was));
  } catch (error) {
    if (reader.live) show((was) => ({ ...was, loading: false, error: messageOf(error) }));
  }
}

/** One read at a time; a change during a read is read after it. */
async function read(link: Link, reader: Reader, show: (change: (was: Reading) => Reading) => void): Promise<void> {
  if (reader.busy) {
    reader.again = true;
    return;
  }
  reader.busy = true;
  // Set while the read is under way, by a change that came meanwhile.
  const changed = (): boolean => reader.again && reader.live;
  do {
    reader.again = false;
    await readOnce(link, reader, show);
  } while (changed());
  reader.busy = false;
}

export function useTranscript(sessionId: string) {
  const { link } = useShell();
  const [reading, setReading] = useState<Reading & { sessionId: string }>({ ...EMPTY, sessionId });
  const reader = useRef<Reader>(newReader(sessionId));
  const show = (change: (was: Reading) => Reading): void => setReading((was) => ({ ...change(was), sessionId }));
  useEffect(() => {
    const at = newReader(sessionId);
    reader.current = at;
    setReading({ ...EMPTY, sessionId });
    void read(link, at, show);
    return () => {
      at.live = false;
    };
  }, [link, sessionId]); // eslint-disable-line react-hooks/exhaustive-deps -- `show` is made anew each time and only sets state
  useEngineEvent(({ event, args }) => {
    if (event === 'projects-changed' || (event === 'cli-busy-state' && args[0] === sessionId && !args[1])) void read(link, reader.current, show);
  });
  const loadEarlier = async (count: number): Promise<void> => {
    const at = reader.current;
    const before = reading.before;
    if (before === undefined) return;
    const result = await link.request('read-session-before', sessionId, before, count);
    if (!at.live) return;
    if (result.error) throw new Error(result.error);
    show((was) => ({ ...was, items: at.transcript.prepend(result.entries ?? []), earlier: result.earlier ?? 0, before: result.before, error: '' }));
  };
  return { ...(reading.sessionId === sessionId ? reading : EMPTY), loadEarlier };
}
