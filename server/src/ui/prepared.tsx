// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A yes that runs something or lets something in is never one letter: the letter only prepares it, the screen says what
// Enter will allow, and Enter gives it. Any other key takes it back and does nothing else, and so does a paste or a press
// of the mouse, and so does another size of the window. What was typed for something else gives nothing: a letter on the
// heels of another is not taken, nor is an Enter that comes with the letter, before the words could be read, or on the
// heels of another Enter. Nor is one taken where what it allows cannot be seen.
//
//   const yes = usePrepared(request.id, focused, reading.shown);
//   { key: 'y', label: 'allow', run: () => yes.prepare('Allow it?', give) }
//   <Prepared yes={yes} />   where the request is in sight
import type { BoxRenderable, KeyEvent, PasteEvent, Renderable } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { inSight, TOO_SMALL } from './guards';
import { keyName, useShell } from './hooks';
import { useTheme } from './theme';

/** The time a yes goes by. A test sets it, so that it never waits. */
export const yesClock = {
  now: (): number => performance.now(),
  /** Runs `run` after `ms`; answers how to call it off. */
  later: (ms: number, run: () => void): (() => void) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};

/**
 * Where the size of the window is asked of the system: the renderer hears of a new one a moment later, and a key may
 * come before it does. A test puts one of its own.
 */
export const yesScreen: { stream: { getWindowSize?: () => readonly number[] } } = { stream: process.stdout };

const windowSize = (): string => yesScreen.stream.getWindowSize?.().join('x') ?? '';

/** A letter this soon after another one is part of a word. */
const ALONE_MS = 3000;
/** An Enter this soon after the words were painted was typed before they were read. */
const READ_MS = 300;
/**
 * An Enter this soon after another one is the same press: a key that is held repeats, and the terminal does not say so.
 * To have it said, every key would have to come as an escape sequence (the kitty protocol sends Enter as it always did
 * until then), and the programs of the sessions would get the releases of the keys too.
 */
const HELD_MS = 120;

const notAlone = (key: string): string => `That yes is not taken: another key was typed just before it. Press ${key} again in a moment.`;

type Renderer = ReturnType<typeof useRenderer>;

/** What starts a report of the mouse, and one that says a press or the wheel (it ends in "M", a release in "m"). */
const REPORT = '\u001b[<';
const PRESS = /^(\d{1,3});\d{1,5};\d{1,5}M/;

/** The numbers of the buttons that what came says were pressed. */
const pressed = (input: Buffer | string): number[] =>
  String(input)
    .split(REPORT)
    .slice(1)
    .flatMap((report) => PRESS.exec(report)?.[1] ?? [])
    .map(Number);

/** Whether a button of the mouse was pressed: a move adds 32 to its number and the wheel 64. */
const pressesMouse = (input: Buffer | string): boolean => pressed(input).some((button) => button < 32);

/** Whether the hand is on the mouse: a button or the wheel, not a move. */
const usesMouse = (input: Buffer | string): boolean => pressed(input).some((button) => Math.floor(button / 32) % 2 === 0);

/** What was heard of the keys and of the mouse. */
export interface Typed {
  /** The key just pressed writes something, and so did one typed just before it. */
  follows: boolean;
  /** It is an Enter, and another Enter came just before it: a held key, as far as can be told. */
  repeats: boolean;
  /** Its name. */
  name: string;
  /** How many keys and pastes came. */
  presses: number;
  /** The last of them, as KeyBinding writes it; '' for a paste. */
  key: string;
  /** It writes something, as a paste does. */
  text: boolean;
  /** A button or the wheel of the mouse was used since it. */
  clicked: boolean;
  /** It was the shell's, as the one after the prefix (ui/prefix.ts). */
  prefixed: boolean;
  /** A key that writes came in the same piece of input, before it or after it: a slow line sends several in one. */
  wrote: boolean;
}

const unheard = (): Typed => ({ follows: false, repeats: false, name: '', presses: 0, key: '', text: false, clicked: false, prefixed: false, wrote: false });

const TypedContext = createContext<Typed>(unheard());

/** What was heard, as it is at the moment it is read. */
export const useTyped = (): Typed => useContext(TypedContext);

/**
 * A key that writes something: a character of any length, as an emoji or what an input method composed, and the one a
 * dead key made. AltGr comes as Control and Alt together.
 */
const writes = ({ ctrl, meta, sequence }: KeyEvent): boolean => ctrl === meta && sequence >= ' ' && sequence !== '\u007f';

/** Counts a key or a paste that came now. */
function count(typed: Typed, key: string, text: boolean): void {
  typed.presses += 1;
  typed.key = key;
  typed.text = text;
  typed.wrote ||= text;
  typed.clicked = false;
  typed.prefixed = false;
}

/** Hears every key before anything can keep it to itself, every paste and the mouse. Answers how to stop. */
function hear({ keyInput, stdin }: Renderer, typed: Typed): () => void {
  let last = Number.NEGATIVE_INFINITY;
  let entered = Number.NEGATIVE_INFINITY;
  const key = (event: KeyEvent): void => {
    const letter = writes(event);
    const pressedKey = keyName(event);
    const enter = pressedKey === 'return';
    const now = yesClock.now();
    count(typed, pressedKey, letter);
    typed.name = event.name;
    typed.follows = letter && now - last < ALONE_MS;
    typed.repeats = enter && now - entered < HELD_MS;
    if (letter) last = now;
    if (enter) entered = now;
  };
  const paste = (): void => {
    last = yesClock.now();
    count(typed, '', true);
  };
  // In front of the others again before each input: one that came since may keep a key from those behind it.
  const first = (): void => {
    keyInput.off('keypress', key);
    keyInput.off('paste', paste);
    keyInput.prependListener('keypress', key);
    keyInput.prependListener('paste', paste);
  };
  const input = (chunk: Buffer | string): void => {
    // Heard before the keys of this piece are read.
    typed.wrote = false;
    // What a click runs was not typed.
    if (pressesMouse(chunk)) typed.follows = false;
    if (usesMouse(chunk)) typed.clicked = true;
    first();
  };
  first();
  stdin.prependListener('data', input);
  return () => {
    keyInput.off('keypress', key);
    keyInput.off('paste', paste);
    stdin.off('data', input);
  };
}

/** Around the shell: what is typed is heard from the start, so that a letter knows what came before it. */
export function HearsTyping({ children }: Readonly<{ children: ReactNode }>): ReactNode {
  const renderer = useRenderer();
  const [typed] = useState(unheard);
  useEffect(() => hear(renderer, typed), [renderer, typed]);
  return <TypedContext.Provider value={typed}>{children}</TypedContext.Provider>;
}

export interface Yes {
  /** What Enter allows now, while the answer is prepared. */
  readonly asks: string | null;
  /** An Enter came before the words could be read, and gave nothing. */
  readonly again: boolean;
  readonly prepare: (asks: string, give: () => void) => void;
  /** Whether the letter just pressed came by itself; says why no yes is taken from one that did not. */
  readonly alone: () => boolean;
  /** The words that say it were painted, in this box. */
  readonly painted: (words: Renderable | null) => void;
}

interface Held {
  readonly off: () => void;
  readonly painted: () => void;
}

interface Answer {
  /** The request is still the one on screen, with the keyboard. */
  readonly here: () => boolean;
  /** The Enter just pressed is on the heels of another one. */
  readonly repeats: () => boolean;
  readonly give: () => void;
  /** An Enter that gives nothing, and leaves the yes prepared. */
  readonly keep: () => void;
  readonly drop: () => void;
}

/** 'keep' is for a key held down, 'early' for an Enter too soon after the words to have been typed for them. */
type Verdict = 'give' | 'keep' | 'early' | 'drop';

/** What a key does to a prepared yes: gives it, keeps it, or takes it back. */
function verdictOf(event: KeyEvent, painted: number | null, { here, repeats }: Answer): Verdict {
  if (painted === null || keyName(event) !== 'return' || !here()) return 'drop';
  if (event.repeated === true || repeats()) return 'keep';
  return yesClock.now() - painted < READ_MS ? 'early' : 'give';
}

/** What the keys do while a yes is prepared, and how to call off the one that waits. */
function keysOf(answer: Answer, painted: () => number | null): { key: (event: KeyEvent) => void; callOff: () => void } {
  const { here, give, keep, drop } = answer;
  // An Enter came too soon: the next may be its first repeat, which a held key sends later than the ones after it.
  let early = false;
  let callOff = (): void => undefined;
  const key = (event: KeyEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    callOff();
    const verdict = verdictOf(event, painted(), answer);
    early ||= verdict === 'early';
    if (verdict === 'keep' || verdict === 'early') {
      keep();
    } else if (verdict === 'give' && early) {
      // So it is given only once no other has followed it, as one would if the key were held.
      callOff = yesClock.later(HELD_MS, () => {
        drop();
        if (here()) give();
      });
    } else {
      drop();
      if (verdict === 'give') give();
    }
  };
  return { key, callOff: () => callOff() };
}

/** Takes every key and paste before anything else does, and hears the mouse, until it is told to stop. */
function hold(renderer: Renderer, answer: Answer): Held {
  const { keyInput, stdin } = renderer;
  const { drop } = answer;
  let painted: number | null = null;
  const { key, callOff } = keysOf(answer, () => painted);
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
  // What it allows may be out of sight at another size.
  renderer.on('resize', drop);
  return {
    off: () => {
      callOff();
      keyInput.off('keypress', key);
      keyInput.off('paste', paste);
      stdin.off('data', input);
      renderer.off('resize', drop);
    },
    painted: () => {
      painted ??= yesClock.now();
    },
  };
}

/** Whether a letter came by itself; why not is said each time, so that nobody thinks the key is broken. */
function useAlone(): () => boolean {
  const { dialogs } = useShell();
  const typed = useTyped();
  return () => {
    if (typed.follows) dialogs.notice(notAlone(typed.name), 'hint');
    return !typed.follows;
  };
}

const always = (): boolean => true;

/** The words that say what Enter allows are to be read too: where they do not fit, the yes is gone. */
const paintedBy =
  (held: RefObject<Held | null>, gone: () => void) =>
  (words: Renderable | null): void => {
    if (inSight(words)) held.current?.painted();
    else queueMicrotask(gone);
  };

interface Waits {
  readonly id: string;
  readonly asks: string;
  readonly again: boolean;
}

/**
 * `id` names the request on screen, and `live` says that it has the keyboard: a change of either drops the answer. `shown`
 * says that what the yes allows can be seen now.
 */
export function usePrepared(id: string, live: boolean, shown: () => boolean = always): Yes {
  const renderer = useRenderer();
  const { dialogs, keysFree } = useShell();
  const typed = useTyped();
  const alone = useAlone();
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
  const small = (): void => dialogs.notice(TOO_SMALL, 'error');
  // Said once the key that asked is done: the notices before it go with it.
  const here = (size: string) => (): boolean => {
    if (now.current !== id || windowSize() !== size) return false;
    const can = shown();
    if (!can) queueMicrotask(small);
    return can;
  };
  const prepare = (asks: string, give: () => void): void => {
    if (!alone()) return;
    if (!shown()) {
      small();
      return;
    }
    drop();
    held.current = hold(renderer, { here: here(windowSize()), repeats: () => typed.repeats, give, drop, keep: () => setWaiting({ id, asks, again: true }) });
    setWaiting({ id, asks, again: false });
  };
  const painted = paintedBy(held, () => {
    drop();
    small();
  });
  const mine = waiting !== null && waiting.id === now.current ? waiting : null;
  return { asks: mine?.asks ?? null, again: mine?.again ?? false, prepare, alone, painted };
}

/** What Enter allows, and that it does: drawn where the request is in sight. */
export function Prepared({ yes }: Readonly<{ yes: Yes }>): ReactNode {
  const theme = useTheme();
  const words = useRef<BoxRenderable>(null);
  if (yes.asks === null) return null;
  const how = yes.again ? 'Press Enter again to allow it' : 'Enter allows it';
  return (
    <box ref={words} flexShrink={0} renderAfter={() => yes.painted(words.current)}>
      <text fg={theme.warning}>{`${yes.asks} ${how}, any other key goes back`}</text>
    </box>
  );
}
