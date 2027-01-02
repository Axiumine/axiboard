// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How many entries and messages the conversation of a transcript has, up to a place in the file. A transcript only grows,
// so what was counted is kept and the next time only the lines added are read: counting one of hundreds of megabytes from
// its start at every look took as long as reading it.
import { isConversationEntry, isMessageEntry, readTranscriptSince } from './transcript-reader';
import type { TranscriptEntry } from './transcript-reader';

interface Counted {
  /** The place in the file counted up to. */
  cursor: number;
  conversation: number;
  messages: number;
}

const NOTHING: Counted = { cursor: 0, conversation: 0, messages: 0 };
/** The transcripts kept in mind, the last asked about first to stay. */
const MOST_FILES = 200;

export class ConversationCounts {
  readonly #known = new Map<string, Counted>();

  /** What the file holds up to `cursor`, the end of one of its lines. */
  async upTo(path: string, cursor: number): Promise<Counted> {
    const known = this.#known.get(path);
    // A place before what was counted, or a file written again, is counted from the start.
    const from = known && known.cursor <= cursor ? known : NOTHING;
    const counted = from.cursor === cursor ? from : await this.#count(path, from, cursor);
    this.#keep(path, counted);
    return counted;
  }

  async #count(path: string, from: Counted, cursor: number): Promise<Counted> {
    const read = await readTranscriptSince(path, from.cursor, cursor);
    const conversation = (read.entries as TranscriptEntry[]).filter(isConversationEntry);
    const start = read.reset ? NOTHING : from;
    return { cursor: read.cursor, conversation: start.conversation + conversation.length, messages: start.messages + conversation.filter(isMessageEntry).length };
  }

  #keep(path: string, counted: Counted): void {
    this.#known.delete(path);
    this.#known.set(path, counted);
    for (const oldest of this.#known.keys()) {
      if (this.#known.size <= MOST_FILES) break;
      this.#known.delete(oldest);
    }
  }
}
