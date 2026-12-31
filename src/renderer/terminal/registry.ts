// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// TerminalRegistry: where each session's xterm is, and who holds it.
//
// A session's terminal is made once, by createTerminalEntry (terminal-manager),
// and lives in the shell's openSessions (app/shell/state.ts) until destroySession. The registry never
// makes or disposes one: it moves the terminal's element (`.terminal-container`,
// with its xterm, search bar and WebGL canvas) between hosts and refits it.
//
// - adopt(id, host) moves the session's terminal into `host` and returns an
//   ownership token. The latest adopt owns the terminal; release(token) of an
//   earlier owner does nothing, so a host that goes away after another took the
//   terminal (React mounts the new slot before it unmounts the old one) never
//   pulls it back.
// - release(token): the owner gives the terminal back to where it was before
//   its first adoption (#terminals, the shell's terminalsEl), or to the place it
//   names, unless it has been moved out of the owner's host since, or closed.
// - restore(element, place): puts a terminal at a place whoever holds it, and
//   ends its ownership: for a view that takes every terminal back at once (the
//   grid's unwrap did so whatever had taken a terminal meanwhile).
// - giveBack(element, host, place): the terminal in `host` leaves it (its owner
//   releases it, else it is restored): a pane or card that goes away.
// - The views that hold a terminal with their own fit (a ResizeObserver, or a
//   fitAndScroll of the page's when they move it) adopt with `fit: false` and
//   say where in the host it goes (`before`): the grid and Overview cards keep
//   it between the header and the footer.
// - The WebGL budget is the page's (window.terminalGpu): a moved terminal keeps
//   its observer, so it gets or gives back its context as it comes on or goes
//   off screen.
import { maybe } from '../../common/maybe';
import { el, openSessions } from '../app/shell/state';
import { fitAndScroll } from './terminal-fit';
import type { TerminalEntry } from './terminal-manager';
import { pageGpu } from './terminal-gpu';
import type { GpuBudget } from './terminal-gpu';

/** What placing and fitting a terminal needs of it: all that one which is no session's has. */
export type PlacedTerminal = Pick<TerminalEntry, 'terminal' | 'element' | 'fitAddon'>;

/** Who holds a terminal: given by adopt, handed back to release. */
export interface TerminalOwnership {
  /** The session id the terminal was adopted by. */
  readonly id: string;
  /** The element the terminal was moved into. */
  readonly host: HTMLElement;
  /** The terminal's element, when the session had one at adoption. */
  readonly element: HTMLElement | null;
}

/** Where adopt puts the terminal, and whether it fits it. */
export interface AdoptOptions {
  /** The child of the host the terminal goes before; at the end when left out or null. */
  before?: Node | null;
  /** Fits the terminal after the move (fitAndScroll), the default; false for a view that fits it itself. */
  fit?: boolean;
}

/** Where release or restore puts the terminal. */
export interface ReturnOptions {
  /** The element it goes into, instead of where it was before its first adoption (#terminals). */
  to?: Node | null;
  /** The child of `to` it goes before; at the end when left out or null. */
  before?: Node | null;
}

/** Where an element was before the registry first moved it. */
interface Home {
  parent: Node;
}

export class TerminalRegistry {
  private readonly owners = new WeakMap<HTMLElement, TerminalOwnership>();
  private readonly homes = new WeakMap<HTMLElement, Home>();
  /** How many times the registry has moved a terminal's element (adopt, release, restore): what the tests count. */
  moves = 0;
  private readonly own: Pick<Map<string, PlacedTerminal>, 'get' | 'values'> | undefined;

  /** Over the sessions' terminals; a view with terminals that are no session's (the merge queue's dashboard) has a registry of its own. */
  constructor(own?: Pick<Map<string, PlacedTerminal>, 'get' | 'values'>) {
    this.own = own;
  }

  /** Read when asked: the shell's map may not be made yet when the page's registry is. */
  private get sessions(): Pick<Map<string, PlacedTerminal>, 'get' | 'values'> {
    return this.own ?? openSessions;
  }

  /** The session's terminal (openSessions), if it has one. */
  entry(id: string): PlacedTerminal | undefined {
    return this.sessions.get(id);
  }

  /** The page's WebGL budget. */
  get gpu(): GpuBudget | undefined {
    return pageGpu();
  }

  /** The current owner of a session's terminal. */
  owner(id: string): TerminalOwnership | undefined {
    const element = this.entry(id)?.element;
    return element ? this.owners.get(element) : undefined;
  }

  /** Who holds this terminal element, if anyone. */
  ownerOf(element: HTMLElement): TerminalOwnership | undefined {
    return this.owners.get(element);
  }

  /** Whether `token` still holds its terminal. */
  isOwner(token: TerminalOwnership): boolean {
    return !!token.element && this.owners.get(token.element) === token;
  }

  /**
   * Moves the session's terminal into `host` (the same xterm, never a new one;
   * before `options.before`), fits it unless `options.fit` is false, and returns
   * the ownership. A terminal already in `host` stays where it is.
   */
  adopt(id: string, host: HTMLElement, options: AdoptOptions = {}): TerminalOwnership {
    const entry = this.entry(id);
    const token: TerminalOwnership = { id, host, element: entry?.element ?? null };
    if (!entry) return token;
    this.owners.set(entry.element, token);
    this.place(token, entry, options);
    return token;
  }

  /** Fits the owner's terminal again (its host was shown after being hidden). */
  refit(token: TerminalOwnership): void {
    if (!this.isOwner(token)) return;
    const entry = this.entryOf(token);
    if (entry && entry.element.parentNode === token.host) fitAndScroll(entry);
  }

  /**
   * The owner gives the terminal back (to `options.to` when given, else where it
   * was before its first adoption); an earlier owner's release does nothing, nor
   * does one whose terminal has left its host since. True when it moved it.
   */
  release(token: TerminalOwnership, options: ReturnOptions = {}): boolean {
    const element = token.element;
    if (!element || !this.isOwner(token)) return false;
    this.owners.delete(element);
    if (element.parentNode !== token.host) return false; // moved out, or closed, since
    this.putBack(element, options);
    return true;
  }

  /**
   * The terminal in `host` leaves it for `options.to` (else its home): its owner
   * releases it, or, put there by other code, it is restored. False when the
   * terminal is not in `host`.
   */
  giveBack(element: HTMLElement, host: Node, options: ReturnOptions = {}): boolean {
    const parent: Node | null = element.parentNode;
    if (parent !== host) return false;
    const token = this.owners.get(element);
    if (token && token.host === host) return this.release(token, options);
    this.restore(element, options);
    return true;
  }

  /** Puts a terminal at `options.to` (else its home) whoever holds it, and ends its ownership. */
  restore(element: HTMLElement, options: ReturnOptions = {}): void {
    this.owners.delete(element);
    this.putBack(element, options);
  }

  private putBack(element: HTMLElement, { to, before = null }: ReturnOptions): void {
    // A page may have no #terminals (a test's), whatever el() says.
    const home = to ?? this.homes.get(element)?.parent ?? maybe(el('terminalsEl'));
    this.moves++;
    if (home) home.insertBefore(element, before);
    else element.remove();
  }

  private place(token: TerminalOwnership, entry: PlacedTerminal, { before = null, fit = true }: AdoptOptions): void {
    const element = entry.element;
    if (element.parentNode !== token.host) {
      if (!this.homes.has(element) && element.parentNode) this.homes.set(element, { parent: element.parentNode });
      this.moves++;
      token.host.insertBefore(element, before);
    }
    if (fit) fitAndScroll(entry);
  }

  /** The entry whose element the token holds, whatever its session id is now (Codex, a fork). */
  private entryOf(token: TerminalOwnership): PlacedTerminal | undefined {
    const byId = this.entry(token.id);
    if (byId && byId.element === token.element) return byId;
    return [...this.sessions.values()].find((entry) => entry.element === token.element);
  }
}

/** The page's registry. */
export const terminalRegistry = new TerminalRegistry();
