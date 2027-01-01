// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is typed from the moment a page of cards asks for a session until its card has the keyboard reaches no other
// session. It is held, and given to the new one when it takes the front within a few seconds; else it is dropped, and
// that is said. The prefix and the key after it are the shell's and go through, and so do the keys of a dialog, and
// those typed on another view or on the side bar.
//
//   const sessionId = await starting(link, () => launch());   around every call that starts one
import type { KeyEvent, KeyHandler, PasteEvent } from '@opentui/core';
import type { Link } from '../../link/link';
import { keyName, messageOf } from '../../ui/hooks';

/** How long the new card may take. */
const HOLD_MS = 5000;

const NOT_SENT = 'What you typed while the new session was starting was not sent.';

type Typed = KeyEvent | PasteEvent;

interface Held {
  readonly typed: Typed[];
  readonly timers: ReturnType<typeof setTimeout>[];
  /** The session the start gave, once it answered. */
  sessionId: string | null;
  /** The cards put in front by hand before it answered. */
  readonly chosen: string[];
  /** What is typed is for the new one no longer: nothing of it is kept. */
  late: boolean;
  /** Something typed was dropped, and that was said. */
  lost: boolean;
}

/** What a start comes to. */
interface Start {
  readonly gave: (sessionId: string) => void;
  /** It gave no session. Answers whether something typed is lost with it. */
  readonly failed: () => boolean;
}

interface Parts {
  readonly input: KeyHandler;
  /** A start asked now goes to a page of cards. */
  readonly stays: () => boolean;
  /** The keyboard is on another view, or on the side bar. */
  readonly away: () => boolean;
  /** No dialog, palette or box has the keyboard. */
  readonly free: () => boolean;
  readonly prefix: () => string;
  readonly say: (text: string) => void;
  /** No card is waited for any longer. */
  readonly forget: (sessionId: string) => void;
}

export class Holder {
  readonly #parts: Parts;
  /** The sessions whose terminal has the keyboard. */
  readonly #focused = new Set<string>();
  #held: Held | null = null;
  /** Stops taking the keys, while some are held. */
  #off: (() => void) | null = null;
  #prefixed = false;

  constructor(parts: Parts) {
    this.#parts = parts;
  }

  asked(): Start | null {
    if (!this.#parts.stays()) return null;
    // What was typed for a start before this one is not for this one.
    if (this.#held) this.#drop(this.#held);
    const held: Held = { typed: [], timers: [], sessionId: null, chosen: [], late: false, lost: false };
    this.#off = this.#listen(held);
    held.timers.push(setTimeout(() => this.#keepNothing(held), HOLD_MS));
    this.#held = held;
    return { gave: (sessionId) => this.#gave(held, sessionId), failed: () => this.#failed(held) };
  }

  /** The terminal of a session has the keyboard. Answers how to say it no longer has. */
  focused(sessionId: string): () => void {
    this.#focused.add(sessionId);
    if (this.#held?.sessionId === sessionId) this.#arrive(this.#held);
    return () => {
      this.#focused.delete(sessionId);
    };
  }

  /** The user chose a card by hand: any other than the one waited for, and what is typed is theirs again. */
  chosen(key: string): void {
    const held = this.#held;
    if (!held) return;
    // Before the answer it may be the one being resumed: told apart once the answer names it.
    if (held.sessionId === null) held.chosen.push(key);
    else if (held.sessionId !== key) this.#drop(held);
  }

  release(): void {
    this.#off?.();
    this.#held?.timers.forEach(clearTimeout);
    this.#off = null;
    this.#held = null;
    this.#prefixed = false;
  }

  /** Takes the keys and the pastes before anything else does. Answers how to stop. */
  #listen(held: Held): () => void {
    const { input } = this.#parts;
    const take = (event: Typed): void => {
      if (this.#parts.away()) {
        // Gone there by hand: the key is for there. Said once it is through, as the next key takes a notice away.
        queueMicrotask(() => this.#keepNothing(held));
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (held.late) this.#lose(held);
      else held.typed.push(event);
    };
    const key = (event: KeyEvent): void => {
      if (!this.#parts.free()) return;
      if (this.#prefixed || keyName(event) === this.#parts.prefix()) this.#prefixed = !this.#prefixed;
      else take(event);
    };
    const paste = (event: PasteEvent): void => {
      if (this.#parts.free()) take(event);
    };
    input.prependListener('keypress', key);
    input.prependListener('paste', paste);
    return () => {
      input.off('keypress', key);
      input.off('paste', paste);
    };
  }

  #gave(held: Held, sessionId: string): void {
    if (this.#held !== held) return;
    held.sessionId = sessionId;
    // Another card was chosen by hand meanwhile: what was typed may be for that one.
    if (held.chosen.some((key) => key !== sessionId)) this.#keepNothing(held);
    if (this.#focused.has(sessionId)) {
      this.#arrive(held);
      return;
    }
    held.timers.push(
      setTimeout(() => {
        this.#drop(held);
        this.#parts.forget(sessionId);
      }, HOLD_MS),
    );
  }

  #failed(held: Held): boolean {
    if (this.#held !== held) return false;
    const lost = held.lost || held.typed.length > 0;
    this.release();
    return lost;
  }

  /** The new session has the keyboard: what was held is typed into it, as it was typed here. */
  #arrive(held: Held): void {
    const { input } = this.#parts;
    // The shell waits for the key after the prefix: it would take the first one held for its command.
    if (this.#prefixed) {
      this.#drop(held);
      return;
    }
    this.release();
    for (const one of held.typed) {
      if ('bytes' in one) input.processPaste(one.bytes, one.metadata);
      else input.processParsedKey(one);
    }
  }

  #keepNothing(held: Held): void {
    held.late = true;
    if (held.typed.length) this.#lose(held);
  }

  #lose(held: Held): void {
    held.typed.length = 0;
    if (held.lost) return;
    held.lost = true;
    this.#parts.say(NOT_SENT);
  }

  #drop(held: Held): void {
    if (held.typed.length) this.#lose(held);
    this.release();
  }
}

const holders = new WeakMap<Link, Holder>();

/** Puts the holder of this interface where the starts and the terminals find it. Answers how to take it away. */
export function holdWith(link: Link, holder: Holder): () => void {
  holders.set(link, holder);
  return () => {
    holder.release();
    holders.delete(link);
  };
}

/** Around a call that starts a session: `ask` answers its id, or undefined when none started. */
export async function starting<T extends string | undefined>(link: Link, ask: () => Promise<T>): Promise<T> {
  const start = holders.get(link)?.asked();
  let sessionId: T;
  try {
    sessionId = await ask();
  } catch (error) {
    if (start?.failed()) throw new Error(`${messageOf(error)} What you typed meanwhile was not sent.`, { cause: error });
    throw error;
  }
  if (sessionId) start?.gave(sessionId);
  else start?.failed();
  return sessionId;
}

/** For an effect of a terminal that has the keyboard. */
export const terminalHasKeys = (link: Link, sessionId: string): (() => void) | undefined => holders.get(link)?.focused(sessionId);

export const cardChosen = (link: Link, key: string): void => holders.get(link)?.chosen(key);
