// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// prompt-improver-windows.js — the Improve prompt window opened in a window
// of its own (its button at the top right of the window in the page).
//
// The window belongs to the session it was opened for, whichever session the
// main window shows afterwards: Insert and Replace always go into that one.
// It starts with the state of the window in the page (the prompt read from
// the terminal, the improved one, the context), handed over once by a token.
//
// The session's terminal, and so the reading of its input box that Replace
// checks, is in the main window, or in the session's own window
// (session-windows.js): Insert and Replace go there as a request
// (prompt-improver-apply-request) and its answer comes back
// (prompt-improver-applied); main then brings that window forward.

import crypto from 'crypto';
import { fieldsOf } from '../common/unknown-values';

const { MAX_PROMPT } = require('../../shared/src/prompt-improver-model') as { MAX_PROMPT: number };

type Cli = 'claude' | 'codex' | 'opencode';

/** The state a window starts with. */
export interface ImproverState {
  sessionId: string;
  cli: Cli;
  title: string;
  folder: string;
  read: { text: string; confident: boolean; reason: string | null };
  original: string;
  improved: string | null;
  mode: 'none' | 'recent';
  engine: Cli | null;
  ms: number;
}

/** A window as this module drives it (a BrowserWindow in the app). */
export interface ImproverWindow {
  on(event: 'closed', listener: () => void): unknown;
  isDestroyed(): boolean;
}

/** The window that has the session's terminal: it also takes the requests. */
export interface ImproverMainWindow extends ImproverWindow {
  webContents: { send(channel: string, ...args: unknown[]): void };
}

export interface PromptImproverWindowsDeps {
  openWindow: (options: { token: string; title: string; sessionId: string }) => ImproverWindow;
  bringForward?: (win: ImproverWindow) => void;
  mainWindow: (sessionId: string) => ImproverMainWindow | null | undefined;
  randomId?: () => string;
  timeoutMs?: number;
}

/** What Insert, Replace and a dictation ask for, and what comes back. */
export interface ApplyResult {
  ok: boolean;
  error?: string;
}

interface PendingApply {
  resolve: (result: ApplyResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

const APPLY_TIMEOUT_MS = 10000;
/** 'look' puts nothing there: it is ok when the prompt is there and empty, and its error else says what is there (hides-prompt.ts). */
const LOOKS = 'look';
const HOW = new Set(['insert', 'replace', 'dictate', LOOKS]);

const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.slice(0, max) : '');
const isCli = (value: unknown): value is Cli => value === 'claude' || value === 'codex' || value === 'opencode';
const line = (value: unknown, max: number): string =>
  text(value, max * 4)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/** The state a window starts with, keeping only known fields of the right kind and size. */
export function cleanState(state?: unknown): ImproverState {
  const s = fieldsOf(state);
  const read = fieldsOf(s.read);
  return {
    sessionId: line(s.sessionId, 200),
    cli: isCli(s.cli) ? s.cli : 'claude',
    title: line(s.title, 200),
    folder: line(s.folder, 300),
    read: { text: text(read.text, MAX_PROMPT), confident: read.confident === true, reason: line(read.reason, 300) || null },
    original: text(s.original, MAX_PROMPT),
    improved: typeof s.improved === 'string' ? text(s.improved, MAX_PROMPT * 2) : null,
    mode: s.mode === 'none' ? 'none' : 'recent',
    engine: isCli(s.engine) ? s.engine : null,
    ms: typeof s.ms === 'number' && Number.isFinite(s.ms) ? s.ms : 0,
  };
}

/** A request to the window that has a session's terminal, as that window gets it; null when there is nothing to put. */
function applyRequest(request: unknown): { sessionId: string; body: Record<string, unknown> } | null {
  const r = fieldsOf(request);
  const how = typeof r.how === 'string' && HOW.has(r.how) ? r.how : null;
  const sessionId = line(r.sessionId, 200);
  const value = text(r.text, MAX_PROMPT * 2);
  if (!how || !sessionId || (how !== LOOKS && !value.trim())) return null;
  return {
    sessionId,
    body: {
      how,
      sessionId,
      cli: isCli(r.cli) ? r.cli : 'claude',
      readText: text(r.readText, MAX_PROMPT),
      readConfident: r.readConfident === true,
      text: value,
    },
  };
}

/** Waits for the answer to the request `id`, which `send` makes; it gives up after `timeoutMs`. */
function awaitAnswer(pending: Map<string, PendingApply>, { id, timeoutMs }: { id: string; timeoutMs: number }, send: () => void): Promise<ApplyResult> {
  return new Promise<ApplyResult>((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve({ ok: false, error: 'The main window did not answer.' });
    }, timeoutMs);
    pending.set(id, { resolve, timer });
    send();
  });
}

/** The main window's answer to a request. */
function takeAnswer(pending: Map<string, PendingApply>, id: string, result: ApplyResult | null | undefined): boolean {
  const p = pending.get(id);
  if (!p) return false;
  pending.delete(id);
  clearTimeout(p.timer);
  const ok = !!(result && result.ok);
  p.resolve(ok ? { ok: true } : { ok: false, error: line(result && result.error, 300) || 'Not done.' });
  return true;
}

/** The windows that are open, by session, and the state each one starts with, by token. */
function createOpenWindows({ openWindow, bringForward, randomId }: { openWindow: PromptImproverWindowsDeps['openWindow']; bringForward: (win: ImproverWindow) => void; randomId: () => string }) {
  const states = new Map<string, ImproverState>();
  const windows = new Map<string, ImproverWindow>();

  /** Opens (or brings forward) the window of a session; `{ ok, existing? }` or `{ ok: false, error }`. */
  function open(state?: unknown): { ok: boolean; existing?: boolean; error?: string } {
    const s = cleanState(state);
    if (!s.sessionId) return { ok: false, error: 'No session.' };
    const existing = windows.get(s.sessionId);
    if (existing && !existing.isDestroyed()) {
      bringForward(existing);
      return { ok: true, existing: true };
    }
    const token = randomId();
    states.set(token, s);
    const win = openWindow({ token, title: s.title, sessionId: s.sessionId });
    windows.set(s.sessionId, win);
    win.on('closed', () => {
      if (windows.get(s.sessionId) === win) windows.delete(s.sessionId);
      states.delete(token);
    });
    return { ok: true };
  }

  /** The state for a window's token, once. */
  function take(token: unknown): ImproverState | null {
    if (typeof token !== 'string') return null;
    const s = states.get(token) || null;
    states.delete(token);
    return s;
  }

  return { open, take, isOpen: (sessionId: string) => !!windows.get(sessionId) };
}

/**
 * deps:
 *   openWindow({ token, title, sessionId }) → a BrowserWindow-like ({ on, isDestroyed })
 *   bringForward(win)                       shows an open window again
 *   mainWindow(sessionId)                   the window with the session's terminal, or null
 *   randomId()                              ids for tokens and requests
 */
export function createPromptImproverWindows(deps: PromptImproverWindowsDeps) {
  const { openWindow, bringForward = () => {}, mainWindow, randomId = () => crypto.randomBytes(12).toString('hex'), timeoutMs = APPLY_TIMEOUT_MS } = deps;
  const { open, take, isOpen } = createOpenWindows({ openWindow, bringForward, randomId });
  const pending = new Map<string, PendingApply>();

  /**
   * Insert or Replace from a window: asks the window that has the session's
   * terminal to do it. Resolves its answer, `{ ok, error? }`.
   */
  function apply(request?: unknown): Promise<ApplyResult> {
    const asked = applyRequest(request);
    if (!asked) return Promise.resolve({ ok: false, error: 'Nothing to put in the session.' });
    const win = mainWindow(asked.sessionId);
    if (!win || win.isDestroyed()) return Promise.resolve({ ok: false, error: 'The main window is not open.' });
    const id = randomId();
    return awaitAnswer(pending, { id, timeoutMs }, () => win.webContents.send('prompt-improver-apply-request', { id, ...asked.body }));
  }

  const applied = (id: string, result?: ApplyResult | null): boolean => takeAnswer(pending, id, result);

  return { open, take, apply, applied, isOpen };
}
