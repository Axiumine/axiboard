// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the "Improve prompt" window holds, as the desktop's controller does, and what its buttons do. It is kept outside
// the window drawn (improve-box.tsx): a dialog over the window takes it off the screen, and it must come back as it was.
import type { ImproverCli, ImproverMode, PromptImproverSettings } from '@axiboard/shared/prompt-improver-model';
import { checkPrompt, engineFor } from '@axiboard/shared/prompt-improver-model';
import type { ImproveResult } from '@axiboard/shared/remote/dto-review';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { idNow, type BoxNow } from '../../ui/prompt-box';
import type { Store } from '../../ui/store';
import { cancelImprovement, improvePrompt } from './data';
import { put, replaceBlocker, type Put } from './put';

interface Opened {
  readonly sessionId: string;
  readonly cli: ImproverCli;
  readonly title: string;
  readonly folder: string;
  readonly settings: PromptImproverSettings;
  /** What the CLI's box held. */
  readonly read: BoxNow;
}

export interface Panel extends Opened {
  readonly source: string;
  readonly improved: string | null;
  /** Why the terminal's prompt may not be replaced by the rewrite, as it was when that came (the session's state too); null when it may. */
  readonly blocker: string | null;
  readonly mode: ImproverMode;
  readonly engine: ImproverCli;
  readonly ms: number;
  /** The run going on; none otherwise. A run that ends tells only the window that still waits for it. */
  readonly run: symbol | null;
  /** The prompt is being typed: one press types it once. */
  readonly typing: boolean;
  readonly error: string | null;
  /** Where the keyboard is: 0 the text, 1 the original, then the buttons. */
  readonly at: number;
}

export const openedPanel = (opened: Opened): Panel => ({
  ...opened,
  source: opened.read.text,
  improved: null,
  blocker: null,
  mode: opened.settings.context,
  engine: engineFor(opened.settings, opened.cli),
  ms: 0,
  run: null,
  typing: false,
  error: null,
  at: 0,
});

type PanelStore = Store<Panel | null>;

export interface PanelDeps {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly store: PanelStore;
  /** The CLI's box of a session as it is now. */
  readonly now: (sessionId: string, cli: string) => BoxNow;
  /** Shows the session that was typed into. */
  readonly show: (sessionId: string) => void;
}

export function change({ store }: PanelDeps, patch: Partial<Panel>): void {
  store.set((was) => was && { ...was, ...patch });
}

/** What the run answered: the improved prompt, or why there is none (nothing of a run that was stopped). */
function taken(panel: Panel, result: ImproveResult): Partial<Panel> {
  if (!result.ok) return { run: null, error: result.cancelled ? null : plainText(result.error ?? 'The prompt could not be improved.') };
  return { run: null, improved: plainText(result.text ?? ''), engine: result.engine ?? panel.engine, ms: result.ms ?? 0, at: 0 };
}

/** What the window says under the rewrite when the prompt may not be replaced; what cannot be read is left to the press. */
function blockerNow(deps: PanelDeps, panel: Panel): Promise<string | null> {
  const sessionId = idNow(deps.link, panel.sessionId);
  return replaceBlocker(deps.link, { sessionId, read: panel.read, now: () => deps.now(sessionId, panel.cli) }).catch(() => null);
}

async function runFor(deps: PanelDeps, panel: Panel): Promise<void> {
  const check = checkPrompt(panel.source);
  if (!check.ok) {
    change(deps, { improved: null, error: String(check.error) });
    return;
  }
  const run = Symbol('improve');
  change(deps, { run, improved: null, error: null, at: 0 });
  const asked = { sessionId: idNow(deps.link, panel.sessionId), text: panel.source, mode: panel.mode, runtime: panel.cli };
  const result = await improvePrompt(deps.link, asked).catch((error: unknown) => ({ ok: false, error: messageOf(error) }));
  const blocker = result.ok ? await blockerNow(deps, panel) : null;
  const now = deps.store.get();
  if (now?.run === run) change(deps, { ...taken(now, result), blocker });
}

/** "Improve", and "Try again" on the original. */
export function improve(deps: PanelDeps): void {
  const panel = deps.store.get();
  if (panel && !panel.run) void runFor(deps, panel);
}

export function stop({ link, store }: PanelDeps): void {
  const panel = store.get();
  if (panel?.run) void cancelImprovement(link, idNow(link, panel.sessionId));
}

/** The window is done: a run going on is stopped. */
export function discard(deps: PanelDeps): void {
  stop(deps);
  deps.store.set(() => null);
}

async function putNow(deps: PanelDeps, asked: Put, done: () => void): Promise<void> {
  change(deps, { typing: true, error: null });
  const why = await put(deps, asked).catch(messageOf);
  change(deps, { typing: false, error: why ? plainText(why) : null });
  if (why !== '') return;
  done();
  deps.show(asked.sessionId);
}

/** "Replace in terminal" and "Insert": the window goes once the text is typed, and the session is shown. */
export function typeIn(deps: PanelDeps, how: Put['how'], done: () => void): void {
  const panel = deps.store.get();
  const text = panel?.improved;
  if (!panel || !text || panel.typing) return;
  const sessionId = idNow(deps.link, panel.sessionId);
  void putNow(deps, { sessionId, cli: panel.cli, how, text, read: panel.read, now: () => deps.now(sessionId, panel.cli) }, done);
}
