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
import { maybe } from '../../common/maybe';
import type { Optional } from '../../common/maybe';
import type { WindowApi } from '../../common/ipc/types';

/** The WebGL addon, as the budget uses it. */
export interface GpuAddon {
  onContextLoss(handler: () => void): unknown;
  dispose(): void;
}

/** What the budget needs of a terminal: it loads the addon into it. */
export interface GpuTerminal {
  loadAddon(addon: Partial<ITerminalAddon>): void;
}

/** clearTimeout, for the timer `setTimeout` gave. */
function clearBrowserTimer(timer: unknown): void {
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
  retryTimer: unknown;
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
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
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

/** A budget's state: its options, the terminals it knows and the count of touches. */
interface Budget extends Required<GpuBudgetOptions> {
  // id -> { id, terminal, element, visible, held, touched, addon, waiting, unsupported, retryTimer, stopObserving, onFocus }
  entries: Map<string, GpuEntry>;
  clock: number;
}

function disposeAddon(budget: Budget, addon: GpuAddon): void {
  const { warn } = budget;
  try {
    addon.dispose();
  } catch (e) {
    warn('[terminal] WebGL addon dispose failed', e);
  }
}

// Disposes the addon. A deliberate release also frees its WebGL context at
// once: the addon never does, and a context nobody frees lives until it is
// garbage-collected, while the browser holds only 16 and evicts the oldest
// live one (maybe a terminal on screen) for the 17th. A context the GPU has
// already taken away needs no freeing.
function release(budget: Budget, entry: GpuEntry, { free = true }: { free?: boolean } = {}): void {
  const { addon } = entry;
  if (!addon) return;
  const { freeContext, warn } = budget;
  entry.addon = null;
  let freed: (() => void) | null | undefined = null;
  if (free) {
    try {
      freed = freeContext(entry.element);
    } catch (e) {
      warn('[terminal] finding the WebGL context failed', e);
    }
  }
  disposeAddon(budget, addon);
  if (freed) {
    try {
      freed();
    } catch (e) {
      warn('[terminal] freeing the WebGL context failed', e);
    }
  }
}

function acquire(budget: Budget, entry: GpuEntry): void {
  const { makeAddon, warn } = budget;
  let addon: GpuAddon | null = null;
  try {
    addon = makeAddon();
    const made = addon;
    made.onContextLoss(() => loseContext(budget, entry, made));
    entry.terminal.loadAddon(made);
    entry.addon = addon;
  } catch (e) {
    // No WebGL here: the DOM renderer stays, as it did before the budget.
    if (addon) disposeAddon(budget, addon);
    entry.unsupported = true;
    warn('[terminal] WebGL addon failed, falling back to DOM renderer', e);
  }
}

// The visible terminals, most recently touched first, share the budget. A
// terminal waiting to retry after a context loss is not asked for one, nor is
// one held back.
function rebalance(budget: Budget): void {
  const wanted = new Set(
    [...budget.entries.values()]
      .filter((entry) => entry.visible && !entry.held && !entry.waiting && !entry.unsupported)
      .sort((a, b) => b.touched - a.touched)
      .slice(0, budget.max),
  );
  for (const entry of budget.entries.values()) if (!wanted.has(entry)) release(budget, entry);
  for (const entry of wanted) if (!entry.addon) acquire(budget, entry);
}

function loseContext(budget: Budget, entry: GpuEntry, addon: GpuAddon): void {
  if (entry.addon !== addon || budget.entries.get(entry.id) !== entry) return;
  release(budget, entry, { free: false });
  entry.waiting = true;
  const { setTimer } = budget;
  entry.retryTimer = setTimer(() => {
    entry.retryTimer = null;
    entry.waiting = false;
    rebalance(budget); // loads again only if it is still on screen and within the budget
  }, TERMINAL_GPU_RETRY_MS);
  rebalance(budget);
}

/**
 * The entry of session `id`, or, given its terminal, the entry of that
 * terminal whatever its id (a re-key the budget did not hear of). Never
 * another terminal's entry.
 */
function entryOf(budget: Budget, id: string, terminal?: object): GpuEntry | undefined {
  const entry = budget.entries.get(id);
  if (!terminal || (entry && isTerminal(entry.terminal, terminal))) return entry;
  return [...budget.entries.values()].find((candidate) => isTerminal(candidate.terminal, terminal));
}

function touchEntry(budget: Budget, entry: GpuEntry): void {
  if (budget.entries.get(entry.id) !== entry) return;
  entry.touched = ++budget.clock;
  rebalance(budget);
}

function touch(budget: Budget, id: string, terminal?: object): void {
  const entry = entryOf(budget, id, terminal);
  if (entry) touchEntry(budget, entry);
}

/** The session of a terminal changed id: the entry moves with it, unless the new id is taken. */
function rekey(budget: Budget, oldId: string, newId: string): void {
  const entry = budget.entries.get(oldId);
  if (!entry || oldId === newId || budget.entries.has(newId)) return;
  budget.entries.delete(oldId);
  entry.id = newId;
  budget.entries.set(newId, entry);
}

/** `held`: the terminal is on screen but draws nothing, and gets no WebGL until it is let go. */
function hold(budget: Budget, id: string, held: unknown, terminal?: object): void {
  const entry = entryOf(budget, id, terminal);
  if (!entry || entry.held === !!held) return;
  entry.held = !!held;
  rebalance(budget);
}

function unregister(budget: Budget, id: string, terminal?: object): void {
  const entry = entryOf(budget, id, terminal);
  if (!entry) return;
  const { clearTimer } = budget;
  budget.entries.delete(entry.id);
  entry.stopObserving?.();
  entry.element.removeEventListener('focusin', entry.onFocus);
  if (entry.retryTimer !== null) clearTimer(entry.retryTimer);
  release(budget, entry);
  rebalance(budget);
}

function register(budget: Budget, id: string, terminal: GpuTerminal, element: HTMLElement): void {
  if (budget.entries.has(id)) unregister(budget, id);
  const { observe } = budget;
  const entry: GpuEntry = {
    id,
    terminal,
    element,
    visible: false,
    held: false,
    touched: ++budget.clock,
    addon: null,
    waiting: false,
    unsupported: false,
    retryTimer: null,
    stopObserving: null,
    onFocus: () => touchEntry(budget, entry),
  };
  budget.entries.set(id, entry);
  element.addEventListener('focusin', entry.onFocus);
  entry.stopObserving = observe(element, (visible) => {
    entry.visible = visible;
    rebalance(budget);
  });
}

export function createGpuBudget({ max = TERMINAL_GPU_MAX, makeAddon, observe, freeContext = () => null, setTimer = setTimeout, clearTimer = clearBrowserTimer, warn = console.warn }: GpuBudgetOptions): GpuBudget {
  const budget: Budget = { max, makeAddon, observe, freeContext, setTimer, clearTimer, warn, entries: new Map(), clock: 0 };
  return {
    register: (id, terminal, element) => register(budget, id, terminal, element),
    unregister: (id, terminal) => unregister(budget, id, terminal),
    touch: (id, terminal) => touch(budget, id, terminal),
    rekey: (oldId, newId) => rekey(budget, oldId, newId),
    hold: (id, held, terminal) => hold(budget, id, held, terminal),
    active: () => [...budget.entries.values()].filter((entry) => entry.addon).map((entry) => entry.id),
  };
}

// Finds the WebGL canvas of a terminal (the addon adds it to .xterm-screen, with
// no class; the layer canvases it also adds have a 2D context) and returns the
// function that loses its context. The lookup must be made before the addon is
// disposed, which removes the canvas. getContext('webgl2') gives a canvas its
// context back, but would make one on a canvas that has none: a canvas of a
// layer is left alone, and so is a canvas that does not answer.
export function findWebglContextLoser(element: HTMLElement): (() => void) | null {
  try {
    const canvas = [...element.querySelectorAll<HTMLCanvasElement>('.xterm-screen canvas')].find((candidate) => !/-layer\b/.test(candidate.className));
    const extension = canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context');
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
      const observer = new IntersectionObserver((records) => {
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
  pageBudget ??= makePageBudget();
  return pageBudget;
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
  // A test's page may have no api, or one without these two.
  const api = maybe<Optional<Pick<WindowApi, 'onSessionDetected' | 'onSessionForked'>>>(window.api);
  api?.onSessionDetected?.((oldId, newId) => pageGpu()?.rekey(oldId, newId));
  api?.onSessionForked?.((oldId, newId) => pageGpu()?.rekey(oldId, newId));
}
