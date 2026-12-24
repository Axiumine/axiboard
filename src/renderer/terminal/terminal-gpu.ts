// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Terminal GPU budget ---
// WebGL contexts are few, and a terminal that is not on screen has no use for
// one. The budget gives a WebGL addon only to the terminals on screen, at most
// `max` of them: when more are visible, the one touched (focused) least
// recently draws with the DOM renderer. A terminal that goes out of sight gives
// its context back, and one whose context the GPU takes away falls back to the
// DOM renderer and tries again a little later, if it is still on screen.
//
// terminal-manager.ts only registers a terminal when it makes it and
// unregisters it when it closes it. A session's id can change while its
// terminal lives on (Codex's real id, a fork, a plan accepted): the budget
// follows session-detected and session-forked as the shell's ipc.ts does, and unregister
// also finds a terminal by itself. A terminal held back (hold: a session shown
// in a window of its own leaves one under a placeholder here,
// session-window/host.ts) draws nothing, so it gets no WebGL while on screen.
//
// The page's budget (pageGpu) is made when it is first read, not when this
// module installs (the WebGL addon is imported from its package, R23g).
import { WebglAddon } from '@xterm/addon-webgl';
import type { ITerminalAddon } from '@xterm/xterm';
import { skipHiddenRedraws } from './hidden-redraw';

/** The WebGL addon, as the budget uses it. */
export interface GpuAddon {
  onContextLoss(handler: () => void): unknown;
  dispose(): void;
}

/** What the budget needs of a terminal: it loads the addon into it. */
export interface GpuTerminal {
  loadAddon(addon: Partial<ITerminalAddon>): void;
}

type Timer = unknown;

/** clearTimeout, for the timer `setTimeout` gave. */
function clearBrowserTimer(timer: Timer): void {
  Reflect.apply(clearTimeout, undefined, [timer]);
}

/** `candidate` is the terminal asked for: compared as objects (a caller may hold a stand-in). */
const isTerminal = (candidate: object, terminal: object): boolean => candidate === terminal;

interface GpuEntry {
  id: string;
  terminal: GpuTerminal;
  element: HTMLElement;
  visible: boolean;
  held: boolean;
  touched: number;
  addon: GpuAddon | null;
  waiting: boolean;
  unsupported: boolean;
  retryTimer: Timer | null;
  stopObserving: (() => void) | null;
  onFocus: () => void;
}

export interface GpuBudgetOptions {
  /** most terminals drawing with WebGL at once */
  max?: number;
  /** a new WebGL addon (with onContextLoss and dispose) */
  makeAddon: () => GpuAddon;
  /** tells cb whether the element is on screen; returns a function that stops */
  observe: (element: HTMLElement, cb: (visible: boolean) => void) => () => void;
  /**
   * called once before the budget disposes an addon on purpose; what it returns
   * is called right after the dispose, to free the addon's WebGL context
   */
  freeContext?: (element: HTMLElement) => (() => void) | null | undefined;
  setTimer?: (fn: () => void, ms: number) => Timer;
  clearTimer?: (timer: Timer) => void;
  warn?: (...args: unknown[]) => void;
}

export interface GpuBudget {
  register(id: string, terminal: GpuTerminal, element: HTMLElement): void;
  /** `terminal` finds the entry whatever its id is now: it is only compared. */
  unregister(id: string, terminal?: object): void;
  touch(id: string, terminal?: object): void;
  rekey(oldId: string, newId: string): void;
  hold(id: string, held: unknown, terminal?: object): void;
  active(): string[];
}

export const TERMINAL_GPU_MAX = 10;
export const TERMINAL_GPU_RETRY_MS = 5000;

export function createGpuBudget({
  max = TERMINAL_GPU_MAX, makeAddon, observe,
  freeContext = () => null, setTimer = setTimeout, clearTimer = clearBrowserTimer, warn = console.warn,
}: GpuBudgetOptions): GpuBudget {
  // id -> { id, terminal, element, visible, held, touched, addon, waiting, unsupported, retryTimer, stopObserving, onFocus }
  const entries = new Map<string, GpuEntry>();
  let clock = 0;

  // Disposes the addon. A deliberate release also frees its WebGL context at
  // once: the addon never does, and a context nobody frees lives until it is
  // garbage-collected, while the browser holds only 16 and evicts the oldest
  // live one (maybe a terminal on screen) for the 17th. A context the GPU has
  // already taken away needs no freeing.
  function release(entry: GpuEntry, { free = true }: { free?: boolean } = {}): void {
    const { addon } = entry;
    if (!addon) return;
    entry.addon = null;
    let freed: (() => void) | null | undefined = null;
    if (free) {
      try { freed = freeContext(entry.element); } catch (e) { warn('[terminal] finding the WebGL context failed', e); }
    }
    disposeAddon(addon);
    if (freed) {
      try { freed(); } catch (e) { warn('[terminal] freeing the WebGL context failed', e); }
    }
  }

  function disposeAddon(addon: GpuAddon): void {
    try { addon.dispose(); } catch (e) { warn('[terminal] WebGL addon dispose failed', e); }
  }

  function acquire(entry: GpuEntry): void {
    let addon: GpuAddon | null = null;
    try {
      addon = makeAddon();
      const made = addon;
      made.onContextLoss(() => loseContext(entry, made));
      entry.terminal.loadAddon(made);
      entry.addon = addon;
    } catch (e) {
      // No WebGL here: the DOM renderer stays, as it did before the budget.
      if (addon) disposeAddon(addon);
      entry.unsupported = true;
      warn('[terminal] WebGL addon failed, falling back to DOM renderer', e);
    }
  }

  // The visible terminals, most recently touched first, share the budget. A
  // terminal waiting to retry after a context loss is not asked for one, nor is
  // one held back.
  function rebalance(): void {
    const wanted = new Set(
      [...entries.values()]
        .filter(entry => entry.visible && !entry.held && !entry.waiting && !entry.unsupported)
        .sort((a, b) => b.touched - a.touched)
        .slice(0, max),
    );
    for (const entry of entries.values()) if (!wanted.has(entry)) release(entry);
    for (const entry of wanted) if (!entry.addon) acquire(entry);
  }

  function loseContext(entry: GpuEntry, addon: GpuAddon): void {
    if (entry.addon !== addon || entries.get(entry.id) !== entry) return;
    release(entry, { free: false });
    entry.waiting = true;
    entry.retryTimer = setTimer(() => {
      entry.retryTimer = null;
      entry.waiting = false;
      rebalance(); // loads again only if it is still on screen and within the budget
    }, TERMINAL_GPU_RETRY_MS);
    rebalance();
  }

  /**
   * The entry of session `id`, or, given its terminal, the entry of that
   * terminal whatever its id (a re-key the budget did not hear of). Never
   * another terminal's entry.
   */
  function entryOf(id: string, terminal?: object): GpuEntry | undefined {
    const entry = entries.get(id);
    if (!terminal || (entry && isTerminal(entry.terminal, terminal))) return entry;
    return [...entries.values()].find(candidate => isTerminal(candidate.terminal, terminal));
  }

  function touchEntry(entry: GpuEntry): void {
    if (entries.get(entry.id) !== entry) return;
    entry.touched = ++clock;
    rebalance();
  }

  function touch(id: string, terminal?: object): void {
    const entry = entryOf(id, terminal);
    if (entry) touchEntry(entry);
  }

  /** The session of a terminal changed id: the entry moves with it, unless the new id is taken. */
  function rekey(oldId: string, newId: string): void {
    const entry = entries.get(oldId);
    if (!entry || oldId === newId || entries.has(newId)) return;
    entries.delete(oldId);
    entry.id = newId;
    entries.set(newId, entry);
  }

  /** `held`: the terminal is on screen but draws nothing, and gets no WebGL until it is let go. */
  function hold(id: string, held: unknown, terminal?: object): void {
    const entry = entryOf(id, terminal);
    if (!entry || entry.held === !!held) return;
    entry.held = !!held;
    rebalance();
  }

  function register(id: string, terminal: GpuTerminal, element: HTMLElement): void {
    if (entries.has(id)) unregister(id);
    const entry: GpuEntry = {
      id, terminal, element, visible: false, held: false, touched: ++clock, addon: null,
      waiting: false, unsupported: false, retryTimer: null, stopObserving: null, onFocus: () => touchEntry(entry),
    };
    entries.set(id, entry);
    element.addEventListener('focusin', entry.onFocus);
    entry.stopObserving = observe(element, visible => {
      entry.visible = Boolean(visible);
      rebalance();
    });
  }

  function unregister(id: string, terminal?: object): void {
    const entry = entryOf(id, terminal);
    if (!entry) return;
    entries.delete(entry.id);
    entry.stopObserving?.();
    entry.element.removeEventListener('focusin', entry.onFocus);
    if (entry.retryTimer !== null) clearTimer(entry.retryTimer);
    release(entry);
    rebalance();
  }

  function active(): string[] {
    return [...entries.values()].filter(entry => entry.addon).map(entry => entry.id);
  }

  return { register, unregister, touch, rekey, hold, active };
}

// Finds the WebGL canvas of a terminal (the addon adds it to .xterm-screen, with
// no class; the layer canvases it also adds have a 2D context) and returns the
// function that loses its context. The lookup must be made before the addon is
// disposed, which removes the canvas. getContext('webgl2') gives a canvas its
// context back, but would make one on a canvas that has none: a canvas of a
// layer is left alone, and so is a canvas that does not answer.
export function findWebglContextLoser(element: HTMLElement): (() => void) | null {
  try {
    const canvas = [...element.querySelectorAll<HTMLCanvasElement>('.xterm-screen canvas')]
      .find(candidate => !/-layer\b/.test(String(candidate.className)));
    const extension = (canvas?.getContext('webgl2') as WebGL2RenderingContext | null | undefined)?.getExtension('WEBGL_lose_context');
    return extension ? () => extension.loseContext() : null;
  } catch {
    return null;
  }
}

// The page's budget. Without a browser's IntersectionObserver (the tests load
// this module without one) there is none.
function makePageBudget(): GpuBudget | undefined {
  if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return undefined;
  const budget = createGpuBudget({
    max: TERMINAL_GPU_MAX,
    makeAddon: () => new WebglAddon(),
    freeContext: findWebglContextLoser,
    // An element with display:none does not intersect, so a hidden terminal is not visible.
    observe: (element, cb) => {
      const observer = new IntersectionObserver(records => {
        const last = records[records.length - 1];
        if (last) cb(last.isIntersecting);
      });
      observer.observe(element);
      return () => observer.disconnect();
    },
  });
  // Every terminal of the page that is registered (after terminal.open()) also stops drawing while off screen.
  return {
    ...budget,
    register: (id, terminal, element) => {
      skipHiddenRedraws(terminal);
      budget.register(id, terminal, element);
    },
  };
}

let pageBudget: GpuBudget | undefined;

/** The page's budget, made when it is first read (when the page has IntersectionObserver then), undefined otherwise. */
export function pageGpu(): GpuBudget | undefined {
  return (pageBudget ??= makePageBudget());
}

/** Replaces the page's budget (what a test's world assigns to window.terminalGpu: testing/page-names/terminal). */
export function setPageGpu(budget: GpuBudget | undefined): void {
  pageBudget = budget;
}

/**
 * The page's budget follows session-detected and session-forked as the shell
 * (app/shell/ipc.ts) moves the terminal in openSessions; the subscriptions are
 * made here, before the shell's, as the classic script made them.
 */
export function installTerminalGpu(): void {
  if (typeof IntersectionObserver === 'undefined') return;
  window.api?.onSessionDetected?.((oldId, newId) => pageGpu()?.rekey(oldId, newId));
  window.api?.onSessionForked?.((oldId, newId) => pageGpu()?.rekey(oldId, newId));
}
