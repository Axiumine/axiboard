// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A yes that runs something or lets something in is never one letter: the letter only prepares it, the screen says what
// Enter will allow, and Enter gives it. Any other key takes it back and does nothing else, and so does a paste or a press
// of the mouse. What was typed for something else gives nothing: a letter on the heels of another is not taken, nor is an
// Enter that comes with the letter or before the words could be read.
//
//   const yes = usePrepared(request.id, focused);
//   { key: 'y', label: 'allow', run: () => yes.prepare('Allow it?', give) }
//   <Prepared yes={yes} />   where the request is in sight
import type { KeyEvent, PasteEvent } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { keyName, useShell } from './hooks';
import { useTheme } from './theme';

/** The time a yes goes by. A test sets it, so that it never waits. */
export const yesClock = { now: (): number => performance.now() };

/** A letter this soon after another one is part of a word. */
const ALONE_MS = 1000;
/** An Enter this soon after the words were painted was typed before they were read. */
const READ_MS = 300;

const NOT_ALONE = 'That yes is not taken: another key was typed just before it. Press it again by itself.';

type Renderer = ReturnType<typeof useRenderer>;

/** What starts a report of the mouse, and the button of one that says a press (it ends in "M", a release in "m"). */
const REPORT = '\u001b[<';
const PRESS = /^(\d{1,3});\d{1,5};\d{1,5}M/;

/** Whether a button of the mouse was pressed: a move adds 32 to its number and the wheel 64. */
const pressesMouse = (input: Buffer | string): boolean =>
  String(input)
    .split(REPORT)
    .slice(1)
    .some((report) => Number(PRESS.exec(report)?.[1] ?? Number.NaN) < 32);

/** Whether the key just pressed is a letter on the heels of another one. */
interface Typed {
  follows: boolean;
}

const TypedContext = createContext<Typed>({ follows: false });

/** A key that writes a character: a letter, a digit, a mark or the space. */
const writes = ({ name, ctrl, meta }: KeyEvent): boolean => !ctrl && !meta && (name.length === 1 || name === 'space');

/** Hears every key before anything can keep it to itself, and the mouse. Answers how to stop. */
function hear({ keyInput, stdin }: Renderer, typed: Typed): () => void {
  let last = Number.NEGATIVE_INFINITY;
  const key = (event: KeyEvent): void => {
    const letter = writes(event);
    const now = yesClock.now();
    typed.follows = letter && now - last < ALONE_MS;
    if (letter) last = now;
  };
  // In front of the others again before each input: one that came since may keep a key from those behind it.
  const first = (): void => {
    keyInput.off('keypress', key);
    keyInput.prependListener('keypress', key);
  };
  const input = (chunk: Buffer | string): void => {
    // What a click runs was not typed.
    if (pressesMouse(chunk)) typed.follows = false;
    first();
  };
  first();
  stdin.prependListener('data', input);
  return () => {
    keyInput.off('keypress', key);
    stdin.off('data', input);
  };
}

/** Around the shell: what is typed is heard from the start, so that a letter knows what came before it. */
export function HearsTyping({ children }: Readonly<{ children: ReactNode }>): ReactNode {
  const renderer = useRenderer();
  const [typed] = useState<Typed>(() => ({ follows: false }));
  useEffect(() => hear(renderer, typed), [renderer, typed]);
  return <TypedContext.Provider value={typed}>{children}</TypedContext.Provider>;
}

export interface Yes {
  /** What Enter allows now, while the answer is prepared. */
  readonly asks: string | null;
  /** An Enter came before the words could be read, and gave nothing. */
  readonly again: boolean;
  readonly prepare: (asks: string, give: () => void) => void;
  /** Whether the letter just pressed came by itself; says once why no yes is taken from one that did not. */
  readonly alone: () => boolean;
  /** The words that say it were painted. */
  readonly painted: () => void;
}

interface Held {
  readonly off: () => void;
  readonly painted: () => void;
}

interface Answer {
  /** The request is still the one on screen, with the keyboard. */
  readonly here: () => boolean;
  readonly give: () => void;
  /** An Enter that gives nothing, and leaves the yes prepared. */
  readonly keep: () => void;
  readonly drop: () => void;
}

/** What a key does to a prepared yes: gives it, keeps it, or takes it back. */
function verdictOf(event: KeyEvent, painted: number | null, here: boolean): 'give' | 'keep' | 'drop' {
  if (painted === null || !here || keyName(event) !== 'return') return 'drop';
  // Held down, or too soon after the words to have been typed for them.
  return event.repeated === true || yesClock.now() - painted < READ_MS ? 'keep' : 'give';
}

/** Takes every key and paste before anything else does, and hears the mouse, until it is told to stop. */
function hold({ keyInput, stdin }: Renderer, { here, give, keep, drop }: Answer): Held {
  let painted: number | null = null;
  const key = (event: KeyEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    const verdict = verdictOf(event, painted, here());
    if (verdict === 'keep') {
      keep();
      return;
    }
    drop();
    if (verdict === 'give') give();
  };
  const paste = (event: PasteEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    drop();
  };
  const input = (chunk: Buffer | string): void => {
    if (pressesMouse(chunk)) drop();
  };
  keyInput.prependListener('keypress', key);
  keyInput.prependListener('paste', paste);
  stdin.prependListener('data', input);
  return {
    off: () => {
      keyInput.off('keypress', key);
      keyInput.off('paste', paste);
      stdin.off('data', input);
    },
    painted: () => {
      painted ??= yesClock.now();
    },
  };
}

/** Whether a letter came by itself; why not is said once for each request. */
function useAlone(id: string): () => boolean {
  const { dialogs } = useShell();
  const typed = useContext(TypedContext);
  const told = useRef<string | null>(null);
  return () => {
    if (!typed.follows) return true;
    if (told.current !== id) dialogs.notice(NOT_ALONE, 'error');
    told.current = id;
    return false;
  };
}

interface Waits {
  readonly id: string;
  readonly asks: string;
  readonly again: boolean;
}

/** `id` names the request on screen, and `live` says that it has the keyboard: a change of either drops the answer. */
export function usePrepared(id: string, live: boolean): Yes {
  const renderer = useRenderer();
  const { keysFree } = useShell();
  const alone = useAlone(id);
  const held = useRef<Held | null>(null);
  const [waiting, setWaiting] = useState<Waits | null>(null);
  const has = live && keysFree;
  const now = useRef<string | null>(null);
  now.current = has ? id : null;
  const drop = useCallback(() => {
    held.current?.off();
    held.current = null;
    setWaiting(null);
  }, []);
  // Another request, or the keyboard gone elsewhere: what was prepared is for nothing on screen. One asked from the
  // list of keys is prepared a moment before the keyboard is back, and stays.
  useEffect(() => drop, [drop, id]);
  useEffect(() => {
    if (!has) drop();
  }, [drop, has]);
  const prepare = (asks: string, give: () => void): void => {
    if (!alone()) return;
    drop();
    held.current = hold(renderer, { here: () => now.current === id, give, drop, keep: () => setWaiting({ id, asks, again: true }) });
    setWaiting({ id, asks, again: false });
  };
  const shown = waiting !== null && waiting.id === now.current ? waiting : null;
  return { asks: shown?.asks ?? null, again: shown?.again ?? false, prepare, alone, painted: () => held.current?.painted() };
}

/** What Enter allows, and that it does: drawn where the request is in sight. */
export function Prepared({ yes }: Readonly<{ yes: Yes }>): ReactNode {
  const theme = useTheme();
  if (yes.asks === null) return null;
  const how = yes.again ? 'Press Enter again to allow it' : 'Enter allows it';
  return (
    <box flexShrink={0} renderAfter={yes.painted}>
      <text fg={theme.warning}>{`${yes.asks} ${how}, any other key goes back`}</text>
    </box>
  );
}
