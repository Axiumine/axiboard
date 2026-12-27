// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminals of the live dashboard, one per project whose tab shows it. They are no session's: they have a
// TerminalRegistry of their own, which <TerminalSlot> takes them from. The page draws its body again often, and the
// tab with it: a terminal outlives that, and ends (with the program in it) once nothing holds it any more.
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { TerminalRegistry } from '../../terminal/registry';
import type { PlacedTerminal } from '../../terminal/registry';
import { terminalContrast, terminalTheme } from '../../terminal/terminal-themes';
import { terminalFontSize } from '../../terminal/terminal-zoom';
import { skipHiddenRedraws } from '../../terminal/hidden-redraw';
import { errorMessage } from '../factory/use-request';

export interface DashboardView {
  /** The id of its terminal in `dashboardRegistry()`. */
  readonly key: string;
  /** Puts xterm in its element, which is in the page by now, and starts the program, once. */
  start(): void;
  /** Fits the terminal to its slot and tells the program. */
  fit(): void;
  /** `listener` hears why the program is not running, now if it is not. */
  watch(listener: (why: string) => void): () => void;
  /** Lets it go: it is ended when nothing takes it again at once. */
  release(): void;
  /** Ends it now: the next hold starts a new one. */
  end(): void;
}

const CLOSED = 'The dashboard closed.';

const entries = new Map<string, PlacedTerminal>();
let registry: TerminalRegistry | null = null;

/** Made when first asked for: this module is loaded from the project page, which the registry's imports lead back to. */
export function dashboardRegistry(): TerminalRegistry {
  registry ??= new TerminalRegistry(entries);
  return registry;
}

const views = new Map<string, Dashboard>();
let made = 0;

class Dashboard implements DashboardView {
  readonly key = `merge-queue-dashboard:${++made}`;
  readonly #projectId: string;
  readonly #element = document.createElement('div');
  readonly #terminal = new Terminal({
    fontSize: terminalFontSize(),
    fontFamily: "'SF Mono', 'Fira Code', 'Cascadia Code', Menlo, monospace",
    theme: terminalTheme(),
    minimumContrastRatio: terminalContrast(),
    scrollback: 0,
    screenReaderMode: true,
  });
  readonly #fitAddon = new FitAddon();
  readonly #listeners = new Set<(why: string) => void>();
  #off: (() => void)[] = [];
  #id: string | null = null;
  #why: string | null = null;
  #started = false;
  #ended = false;
  holders = 0;

  constructor(projectId: string) {
    this.#projectId = projectId;
    this.#element.className = 'mq-terminal';
    this.#terminal.loadAddon(this.#fitAddon);
    // xterm takes Tab both ways: Shift+Tab goes to the page, so that the keyboard can leave the terminal.
    this.#terminal.attachCustomKeyEventHandler((event) => !(event.key === 'Tab' && event.shiftKey));
    // The registry moves the element and nothing else (the slot does not fit: fit() does).
    entries.set(this.key, { element: this.#element, terminal: this.#terminal, fitAddon: this.#fitAddon });
  }

  start(): void {
    if (this.#started) return;
    this.#started = true;
    this.#terminal.open(this.#element);
    skipHiddenRedraws(this.#terminal);
    this.#fitAddon.fit();
    this.#off = [
      window.api.onMergeQueueDashboardData((id, data) => {
        if (id === this.#id) this.#terminal.write(data);
      }),
      window.api.onMergeQueueDashboardExit((id) => {
        if (id === this.#id) this.#over(CLOSED);
      }),
    ];
    this.#terminal.onData((data) => {
      if (this.#id) window.api.sendMergeQueueDashboardInput(this.#id, data);
    });
    this.#terminal.onResize(({ cols, rows }) => {
      if (this.#id) window.api.resizeMergeQueueDashboard(this.#id, { cols, rows });
    });
    void this.#open();
  }

  async #open(): Promise<void> {
    const { cols, rows } = this.#terminal;
    try {
      const answer = await window.api.openMergeQueueDashboard(this.#projectId, { cols, rows });
      if ('error' in answer) this.#over(answer.error);
      else if (this.#ended) window.api.closeMergeQueueDashboard(answer.id);
      else this.#id = answer.id;
    } catch (cause) {
      this.#over(errorMessage(cause));
    }
  }

  #over(why: string): void {
    this.#id = null;
    this.#why = why;
    for (const listener of this.#listeners) listener(why);
  }

  fit(): void {
    this.#fitAddon.fit();
  }

  watch(listener: (why: string) => void): () => void {
    this.#listeners.add(listener);
    if (this.#why !== null) listener(this.#why);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  release(): void {
    this.holders -= 1;
    setTimeout(() => {
      if (this.holders === 0) this.end();
    }, 0);
  }

  /** Ends it now. */
  end(): void {
    if (this.#ended) return;
    this.#ended = true;
    // Only an ended one is ever replaced in the map.
    views.delete(this.#projectId);
    entries.delete(this.key);
    for (const off of this.#off) off();
    if (this.#id) window.api.closeMergeQueueDashboard(this.#id);
    this.#terminal.dispose();
    this.#element.remove();
  }
}

/** A window that goes takes its dashboards with it: React does not unmount then. */
function endAll(): void {
  for (const view of [...views.values()]) view.end();
}

/** The dashboard of a project's tab, held until release(). */
export function holdDashboard(projectId: string): DashboardView {
  window.addEventListener('pagehide', endAll);
  const view = views.get(projectId) ?? new Dashboard(projectId);
  views.set(projectId, view);
  view.holders += 1;
  return view;
}
