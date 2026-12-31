// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Improve prompt window's state and actions, as prompt-improver-view.js
// keeps them (its `promptImproverDialog`): the session it belongs to, the
// prompt read from the terminal, the improved one, the context mode, a run
// going on and its error. The React view (PromptImprover.tsx) draws its
// snapshot; render() makes a new one where the legacy view drew, and the view
// draws the dialog's content anew each time, as the legacy innerHTML did.
import * as ImproverModel from '../../../../shared/src/prompt-improver-model';
import type { ApplyRequest, ImproverState, PromptRead } from '../../../common/ipc/types';
import { messageIn, reasonOf, textOr } from '../../../common/unknown-values';
import { listenOnBothWindows } from '../sidebar/owner-document';

const PROMPT_IMPROVER_MAX_KEY = 'promptImprover.expanded';

export type Read = PromptRead;
export type { ApplyRequest, ImproverState };

export type Dialog = {
  windowMode: boolean;
  sessionId: string;
  cli: string;
  title: string | undefined;
  folder: string | undefined;
  engine: string;
  read: Read;
  original: string;
  improved: string | null;
  ms: number;
  mode: string;
  running: boolean;
  error: string | null;
  expanded: boolean;
  canReplace?: boolean;
  /** The session's terminal entry in the main window, for its id now and Replace. */
  entry: { session?: { sessionId?: string } } | null;
};

/** A keydown as the listeners of both windows give it: the members of a KeyboardEvent the window reads. */
type KeyEvent = Event & Partial<Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'isComposing'>>;

/** What the window needs from the page it is in: the main window, or a window of its own. */
export interface ImproverHost {
  /** Why Replace cannot act, or null. */
  replaceBlocker(d: Dialog): string | null;
  apply(request: ApplyRequest): Promise<{ ok: boolean; error?: string } | null> | { ok: boolean; error?: string };
  /** The dialog is done: close the window, or remove the overlay and focus the terminal. */
  closed(d: Dialog, focus: boolean): void;
}

interface ImproverApi {
  improvePrompt(sessionId: string, prompt: string, options: { mode: string; runtime: string }): Promise<{ ok?: boolean; text?: string; engine?: string; ms?: number; cancelled?: boolean; error?: string } | null>;
  cancelPromptImprovement(sessionId: string): Promise<unknown>;
  writeClipboard(text: string): Promise<unknown>;
  openPromptImproverWindow(state: object): Promise<{ ok?: boolean; error?: string } | null>;
}

const api = (): ImproverApi => window.api;
/** The shared improver model (prompt-improver-model.ts), as the phone uses it. */
export const improverModel = (): typeof ImproverModel => ImproverModel;

export function improverExpanded(): boolean {
  try {
    return localStorage.getItem(PROMPT_IMPROVER_MAX_KEY) === '1';
  } catch {
    return false;
  }
}

function setImproverExpanded(on: boolean): void {
  try {
    if (on) localStorage.setItem(PROMPT_IMPROVER_MAX_KEY, '1');
    else localStorage.removeItem(PROMPT_IMPROVER_MAX_KEY);
  } catch {
    /* as the legacy view */
  }
}

export type Snapshot = { dialog: Dialog | null; seq: number };

type Rewrite = Awaited<ReturnType<ImproverApi['improvePrompt']>>;

/** What the run answered, into the dialog: the improved prompt, or why there is none (nothing of a run that was stopped). */
function takeRewrite(d: Dialog, res: Rewrite): void {
  if (res && res.ok) {
    d.improved = res.text ?? '';
    d.engine = res.engine || d.engine;
    d.ms = res.ms || 0;
  } else if (!(res && res.cancelled)) {
    d.error = (res && res.error) || 'The prompt could not be improved.';
  }
}

export class PromptImproverController {
  readonly host: ImproverHost;
  dialog: Dialog | null = null;
  settings: ImproverModel.PromptImproverSettings | null = null;
  /** The copy button's text after a copy, until the next draw. */
  private snapshot: Snapshot = { dialog: null, seq: 0 };
  private readonly listeners = new Set<() => void>();
  /** Stops the open dialog's key listener (heard in both windows). */
  private stopKeyListener: (() => void) | null = null;

  constructor(host: ImproverHost) {
    this.host = host;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): Snapshot => this.snapshot;

  render(): void {
    const d = this.dialog;
    if (d && d.improved !== null) d.canReplace = !this.host.replaceBlocker(d);
    this.snapshot = { dialog: d ? { ...d } : null, seq: this.snapshot.seq + 1 };
    for (const listener of [...this.listeners]) listener();
  }

  newDialog(state: ImproverState, { windowMode = false, entry = null as Dialog['entry'] } = {}): Dialog {
    const M = improverModel();
    const settings = this.settings || M.DEFAULT_SETTINGS;
    return {
      windowMode,
      entry,
      sessionId: state.sessionId,
      cli: state.cli,
      title: state.title,
      folder: state.folder,
      engine: state.engine || M.engineFor(settings, state.cli),
      read: state.read,
      original: state.original,
      improved: state.improved == null ? null : state.improved,
      ms: state.ms || 0,
      mode: state.mode || settings.context,
      running: false,
      error: null,
      expanded: !windowMode && improverExpanded(),
    };
  }

  /** Shows a dialog and listens to its keys (Escape, Mod+Enter), on the document's capture. */
  show(d: Dialog): void {
    const onKey = (e: KeyEvent) => {
      if (this.dialog !== d) return;
      if (e.key === 'Escape') {
        this.escape(d, e);
        return;
      }
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.isComposing) {
        e.preventDefault();
        this.submit(d);
      }
    };
    this.stopKeyListener?.();
    this.stopKeyListener = listenOnBothWindows('document', 'keydown', onKey, { capture: true });
    this.dialog = d;
    this.render();
  }

  /** Escape stops a run going, else closes the dialog; a window of its own stays. */
  private escape(d: Dialog, e: KeyEvent): void {
    if (!d.running && d.windowMode) return;
    e.stopPropagation();
    e.preventDefault();
    if (d.running) this.stop(d);
    else this.close();
  }

  /** Mod+Enter: improves the prompt, or puts the improved one to use. */
  private submit(d: Dialog): void {
    if (d.running) return;
    if (d.improved === null) void this.run(d);
    else void this.apply(d, d.canReplace === false ? 'insert' : 'replace');
  }

  close({ focus = true } = {}): void {
    const d = this.dialog;
    if (!d) return;
    this.dialog = null;
    if (d.running)
      api()
        .cancelPromptImprovement(d.sessionId)
        .catch(() => {});
    this.stopKeyListener?.();
    this.stopKeyListener = null;
    if (d.windowMode) {
      window.close();
      return;
    }
    this.render();
    this.host.closed(d, focus);
  }

  /** The session's id now: a fork or a resume may have changed it since the window opened. */
  sessionId(d: Dialog): string {
    return (d.entry && d.entry.session && d.entry.session.sessionId) || d.sessionId;
  }

  async run(d: Dialog): Promise<void> {
    if (d.running || this.dialog !== d) return;
    const check = improverModel().checkPrompt(d.original);
    if (!check.ok) {
      d.error = check.error ?? null;
      this.render();
      return;
    }
    d.running = true;
    d.error = null;
    this.render();
    let res: Rewrite;
    try {
      res = await api().improvePrompt(this.sessionId(d), d.original, { mode: d.mode, runtime: d.cli });
    } catch (err) {
      res = { ok: false, error: reasonOf(err) };
    }
    if (this.dialog !== d) return;
    d.running = false;
    takeRewrite(d, res);
    this.render();
  }

  stop(d: Dialog): void {
    api()
      .cancelPromptImprovement(this.sessionId(d))
      .catch(() => {});
  }

  again(d: Dialog): void {
    d.improved = null;
    d.error = null;
    this.render();
    void this.run(d);
  }

  toggleExpanded(d: Dialog): void {
    d.expanded = !d.expanded;
    setImproverExpanded(d.expanded);
    this.render();
  }

  /** Hands the window over to a window of its own, with what it holds now. */
  async openWindow(d: Dialog): Promise<void> {
    if (d.running) return;
    const state = {
      sessionId: this.sessionId(d),
      cli: d.cli,
      title: d.title,
      folder: d.folder,
      read: d.read,
      original: d.original,
      improved: d.improved,
      mode: d.mode,
      engine: d.engine,
      ms: d.ms,
    };
    let res: { ok?: boolean; error?: string | undefined } | null;
    try {
      res = await api().openPromptImproverWindow(state);
    } catch (err) {
      res = { ok: false, error: err ? messageIn(err) : undefined };
    }
    if (!res || !res.ok) {
      this.notDone(d, res, 'The window could not open.');
      return;
    }
    this.close({ focus: false });
  }

  /** Says in the dialog why what was asked was not done: what the answer says, else `words`. */
  private notDone(d: Dialog, res: { error?: string | undefined } | null, words: string): void {
    d.error = res?.error || words;
    this.render();
  }

  /** Puts the improved prompt to use: copy, insert at the cursor, or replace the terminal's prompt. */
  async apply(d: Dialog, how: string, copyButton?: HTMLElement | null): Promise<void> {
    const text = textOr(d.improved).trim();
    if (!text) return;
    if (how === 'copy') {
      await api().writeClipboard(text);
      if (copyButton) copyButton.textContent = 'Copied';
      return;
    }
    const request: ApplyRequest = { sessionId: this.sessionId(d), cli: d.cli, how, readText: d.read.text, readConfident: d.read.confident, text };
    let res: { ok: boolean; error?: string | undefined } | null;
    try {
      res = await this.host.apply(request);
    } catch (err) {
      res = { ok: false, error: err ? messageIn(err) : undefined };
    }
    if (this.dialog !== d) return;
    if (!res || !res.ok) {
      this.notDone(d, res, 'Not done.');
      return;
    }
    this.close({ focus: false });
  }
}
