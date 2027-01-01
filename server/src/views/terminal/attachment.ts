// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The attachment of one session's terminal, without what draws it: it fits the program to the size of the screen, attaches,
// writes what comes and sends what is typed, and takes the size back when another device lets it go.
import { exitLineOf } from '../../link/exit-line';
import type { Link, LinkEvent } from '../../link/link';
import { messageOf } from '../../ui/hooks';
import type { TerminalHandle } from '../../ui/terminal-box';

export type Phase = 'waiting' | 'live' | 'ended' | 'failed';

export interface AttachState {
  readonly phase: Phase;
  readonly error: string | null;
  /** The program is sized for another device: the next key takes it back. */
  readonly foreign: boolean;
}

export interface Size {
  readonly cols: number;
  readonly rows: number;
}

export interface Attachment {
  readonly resize: (cols: number, rows: number) => void;
  /** The screen is too small for a program: nothing is sent, and what comes meanwhile is drawn wrong. */
  readonly shrunk: () => void;
  /** What the embedded terminal gives; `typed` for what the user did, not for the terminal's own answers. */
  readonly input: (data: string, typed: boolean) => void;
  /** Takes the size back, as when the user returns to this window. */
  readonly reclaim: () => void;
  readonly detach: () => void;
}

/** The size the computer gives a program back when a phone lets its own go (app/terminal-io.ts). */
export const RELEASED: Size = { cols: 120, rows: 30 };

const clamp = (value: number, least: number, most: number): number => Math.max(least, Math.min(most, Math.floor(value)));

/** The smallest terminal fit-terminal takes (remote-api.ts): under it a program is not given the size of its box. */
export const LEAST: Size = { cols: 20, rows: 5 };

export const tooSmall = (cols: number, rows: number): boolean => cols < LEAST.cols || rows < LEAST.rows;

/** As fit-terminal takes it (remote-api.ts). */
export const fitted = (cols: number, rows: number): Size => ({ cols: clamp(cols, LEAST.cols, 500), rows: clamp(rows, LEAST.rows, 300) });

const same = (a: Size, b: Size): boolean => a.cols === b.cols && a.rows === b.rows;

/** A report of the mouse, or of the window losing the focus: nothing the user typed. */
export const passive = (data: string): boolean => data === '\x1b[O' || data.startsWith('\x1b[<') || data.startsWith('\x1b[M');

/** The most the computer takes in one write to a terminal (remote-api.ts). */
const MOST_INPUT = 65_536;

/** A paste in the pieces the computer takes, none of them ending in half a character. */
export function pieces(data: string): string[] {
  const made: string[] = [];
  let at = 0;
  while (at < data.length) {
    const piece = data.slice(at, at + MOST_INPUT);
    const halved = at + MOST_INPUT < data.length && /[\uD800-\uDBFF]$/.test(piece);
    made.push(halved ? piece.slice(0, -1) : piece);
    at += halved ? MOST_INPUT - 1 : MOST_INPUT;
  }
  return made;
}

export interface AttachmentParts {
  readonly link: Link;
  readonly sessionId: string;
  readonly screen: TerminalHandle;
  readonly onState: (state: AttachState) => void;
  /** A card shows it small: the program gets the size it had back when the card goes. */
  readonly card?: boolean | undefined;
}

interface Attached extends AttachmentParts {
  /** The size of the screen, once it is laid out. */
  size: Size;
  laidOut: boolean;
  /** The screen was too small since the last size it had. */
  spoilt: boolean;
  state: AttachState;
}

function change(at: Attached, next: Partial<AttachState>): void {
  const state = { ...at.state, ...next };
  if (state.phase === at.state.phase && state.error === at.state.error && state.foreign === at.state.foreign) return;
  at.state = state;
  at.onState(state);
}

/** What the engine answers for a session with no program (app/phone-methods.ts). */
export const NOT_RUNNING = 'This session is not running';

const failed = (at: Attached) => (error: unknown) => {
  const message = messageOf(error);
  change(at, message === NOT_RUNNING ? { phase: 'ended' } : { phase: 'failed', error: message });
};

/** A write that was refused is said, and the terminal stays: the session runs. */
const refused = (at: Attached) => (error: unknown) => {
  const message = messageOf(error);
  change(at, message === NOT_RUNNING ? { phase: 'ended' } : { error: message });
};

function fit(at: Attached): void {
  change(at, { foreign: false });
  const { cols, rows } = at.size;
  const asked = at.card ? at.link.request('fit-terminal', at.sessionId, cols, rows, true) : at.link.request('fit-terminal', at.sessionId, cols, rows);
  asked.catch(failed(at));
}

function attach(at: Attached): void {
  at.link.request('attach-terminal', at.sessionId).then(() => change(at, { phase: at.state.phase === 'waiting' ? 'live' : at.state.phase }), failed(at));
}

function sized(at: Attached, cols: unknown, rows: unknown): void {
  if (typeof cols !== 'number' || typeof rows !== 'number') return;
  if (!at.laidOut || same(at.size, { cols, rows })) change(at, { foreign: false });
  else if (same(RELEASED, { cols, rows })) fit(at);
  else change(at, { foreign: true });
}

/** Under what a session that died wrote last, why it ended, as the desktop's terminal writes it. */
function exited(at: Attached, how: readonly unknown[]): void {
  const line = exitLineOf(how);
  if (line !== null) at.screen.write(line);
  change(at, { phase: 'ended' });
}

function heard(at: Attached, { event, args }: LinkEvent): void {
  const [sessionId, first, second] = args;
  if (sessionId !== at.sessionId) return;
  if (event === 'terminal-data' && typeof first === 'string') at.screen.write(first);
  else if (event === 'terminal-reset' && typeof first === 'string') at.screen.replay(first);
  else if (event === 'terminal-overflow') attach(at);
  else if (event === 'terminal-size') sized(at, first, second);
  else if (event === 'process-exited') exited(at, args.slice(1));
}

/** The first size comes only when the screen is laid out: the program is attached then. */
export function createAttachment(parts: AttachmentParts): Attachment {
  const at: Attached = { ...parts, size: RELEASED, laidOut: false, spoilt: false, state: { phase: 'waiting', error: null, foreign: false } };
  const off = at.link.onEvent((event) => heard(at, event));
  return {
    resize: (cols, rows) => {
      const first = !at.laidOut;
      const { spoilt } = at;
      const next = fitted(cols, rows);
      if (!first && !spoilt && same(at.size, next)) return;
      at.laidOut = true;
      at.spoilt = false;
      at.size = next;
      fit(at);
      // Attaching again gives the output from the start, for a screen that drew some of it wrong.
      if (first || spoilt) attach(at);
    },
    shrunk: () => {
      at.spoilt = true;
    },
    input: (data, typed) => {
      if (at.state.phase === 'ended' || at.state.phase === 'failed') return;
      if (typed && at.state.foreign && !passive(data)) fit(at);
      change(at, { error: null });
      for (const piece of pieces(data)) at.link.request('terminal-input', at.sessionId, piece).catch(refused(at));
    },
    reclaim: () => {
      if (at.state.foreign) fit(at);
    },
    detach: () => {
      off();
      // The program takes the computer's size again, then it is heard no more.
      at.link.request('unfit-terminal', at.sessionId).catch(() => undefined);
      at.link.request('detach-terminal', at.sessionId).catch(() => undefined);
    },
  };
}
