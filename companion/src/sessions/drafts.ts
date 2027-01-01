// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { create } from 'zustand';

import { ConnectionError, TimeoutError, UnansweredError } from '@/remote/client';
import { terminalSend, type PendingAttachment } from './attachments';

// What is being written to each session, kept while the app is alive:
// switching between Chat and Terminal, or leaving the session and coming
// back, keeps the text and the attachments.

export type AttachmentItem = PendingAttachment & {
  id: string;
  state: 'uploading' | 'done' | 'failed';
  /** Where the computer saved it, once done. */
  path?: string;
  error?: string;
  /** False when trying again cannot help (too large). */
  retryable?: boolean;
};

export type Draft = {
  text: string;
  attachments: AttachmentItem[];
  /** A Send on its way: a terminal's line (sendLine), or in a session's own draft the chat's (sendDraft) or sendText's. */
  sending?: boolean;
  /** In a session's own draft: what may wait at its prompt, for the chat and the terminal alike. */
  doubt?: Doubt;
};

/** What one write took out of a field: text of the terminal's line or of the chat's draft, and attachments. */
type Carried = { session: string; line: boolean; text: string; ids: string[] };

/**
 * A write with no answer: what it carried may be at the session's prompt, not run. `enter`: it was an Enter.
 * `arrived`: the answer came after all, so only the Enter is missing. `pressing`: an Enter alone is on its way.
 */
export type Doubt = Carried & { enter: boolean; arrived?: boolean; pressing?: boolean };

type Write = (data: string) => Promise<unknown>;
type Wait = (ms: number) => Promise<void>;

const EMPTY: Draft = { text: '', attachments: [] };

export const useDrafts = create<{ bySession: Record<string, Draft> }>(() => ({ bySession: {} }));

export function getDraft(sessionId: string): Draft {
  return useDrafts.getState().bySession[sessionId] || EMPTY;
}

function update(sessionId: string, change: (draft: Draft) => Draft) {
  useDrafts.setState((state) => ({ bySession: { ...state.bySession, [sessionId]: change(state.bySession[sessionId] || EMPTY) } }));
}

export function setDraftText(sessionId: string, text: string) {
  update(sessionId, (draft) => ({ ...draft, text }));
}

export function updateDraftAttachments(sessionId: string, change: (items: AttachmentItem[]) => AttachmentItem[]) {
  update(sessionId, (draft) => ({ ...draft, attachments: change(draft.attachments) }));
}

export function clearDraft(sessionId: string) {
  update(sessionId, () => EMPTY);
}

/** The key of what is in a session's terminal field, apart from the chat's draft. */
export const lineOf = (sessionId: string) => `terminal:${sessionId}`;

// The id a session got in place of another, for what is still on its way to it.
const movedTo = new Map<string, string>();

/** The id a session has now: the computer drops, with no word, what is written to the one it had before. */
export function idNow(sessionId: string): string {
  let now = sessionId;
  for (let next = movedTo.get(now); next !== undefined; next = movedTo.get(now)) now = next;
  return now;
}

/** A session that got another id (a fork, Codex's own) keeps what is in its terminal field, and what is being sent goes on to it. */
export function moveLine(from: string, to: string) {
  movedTo.delete(to);
  if (from !== to) movedTo.set(from, to);
  moveDoubt(from, to);
  const { text } = getDraft(lineOf(from));
  if (!text) return;
  setDraftText(lineOf(to), text);
  setDraftText(lineOf(from), '');
}

/** A session's draft, kept up to date. */
export function useDraft(sessionId: string): Draft {
  return useDrafts((state) => state.bySession[sessionId] || EMPTY);
}

/**
 * Whether a draft can go: something to send, and no attachment still
 * uploading or failed. `attach` false when the computer takes no
 * attachments: they are not shown, so they neither count nor hold it back.
 */
export function draftReady(draft: Draft, attach = true): boolean {
  const items = attach ? draft.attachments : [];
  if (items.some((item) => item.state !== 'done')) return false;
  return !!draft.text.trim() || items.length > 0;
}

export const doubtOf = (sessionId: string): Doubt | undefined => getDraft(idNow(sessionId)).doubt;

function setDoubt(sessionId: string, doubt: Doubt | undefined) {
  update(idNow(sessionId), (draft) => ({ ...draft, doubt }));
}

function moveDoubt(from: string, to: string) {
  const { doubt } = getDraft(from);
  if (!doubt) return;
  update(from, (draft) => ({ ...draft, doubt: undefined }));
  update(to, (draft) => ({ ...draft, doubt }));
}

function forgetDoubt(sessionId: string) {
  setDoubt(sessionId, undefined);
}

/** An Enter or a Ctrl+C typed at the terminal: nothing of an old send waits there. What is still in a field stays in doubt. */
export function promptDone(sessionId: string) {
  const doubt = doubtOf(sessionId);
  if (doubt && !doubt.text && !doubt.ids.length) forgetDoubt(sessionId);
}

// What was typed in the field meanwhile stays after what was sent; a text changed otherwise stays whole.
function dropSentText(key: string, sent: string) {
  update(key, (draft) => ({ ...draft, text: draft.text.startsWith(sent) ? draft.text.slice(sent.length) : draft.text }));
}

// What the computer has leaves its field.
function drop({ session, line, text, ids }: Carried) {
  if (text) dropSentText(line ? lineOf(idNow(session)) : session, text);
  if (ids.length) updateDraftAttachments(session, (items) => items.filter((item) => !ids.includes(item.id)));
}

// No answer: what the write carried may be at the prompt. The answer may still come, and say.
function keepDoubt(doubt: Doubt, error: unknown) {
  if (!(error instanceof UnansweredError)) return;
  setDoubt(doubt.session, doubt);
  if (error instanceof TimeoutError) {
    void error.late?.then(
      () => gotThere(doubt),
      (why: unknown) => refused(doubt, why),
    );
  }
}

// It got there after all: what it carried leaves the field. An Enter ran it; otherwise the Enter is what is left.
function gotThere(doubt: Doubt) {
  if (doubtOf(doubt.session) !== doubt) return;
  drop(doubt);
  setDoubt(doubt.session, doubt.enter ? undefined : { ...doubt, text: '', ids: [], arrived: true });
}

// The computer refused it: it is not at the prompt. A lost connection says nothing of that.
function refused(doubt: Doubt, why: unknown) {
  if (!(why instanceof ConnectionError) && doubtOf(doubt.session) === doubt) forgetDoubt(doubt.session);
}

/** The Enter alone, for what may wait at the prompt: what went with it leaves its field once the computer has the Enter. */
export async function sendEnter(sessionId: string, write: Write): Promise<void> {
  const doubt = doubtOf(sessionId);
  if (!doubt || doubt.pressing) return;
  setDoubt(sessionId, { ...doubt, pressing: true });
  try {
    await write('\r');
  } catch (error) {
    // As it was before, unless this Enter is in doubt too.
    setDoubt(sessionId, doubt);
    keepDoubt({ ...doubt, enter: true, arrived: false }, error);
    throw error;
  }
  drop(doubt);
  forgetDoubt(sessionId);
}

const pause: Wait = (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** What did not get to the computer of a field: all of it, a part of it, or its Enter alone. */
export type LineFailure = { at: 'all' | 'part' | 'enter'; error: unknown };

type Outgoing = { session: string; line: boolean; text: string; sent: AttachmentItem[]; wire: string };

/**
 * Writes `wire` for the field's text, the attachments' paths on the computer as one bracketed paste, then Enter a
 * moment later. What the computer has leaves the field write by write, so sending again never types it twice.
 */
async function deliver({ session, line, text, sent, wire }: Outgoing, write: Write, wait: Wait): Promise<LineFailure | null> {
  const ids = sent.map((item) => item.id);
  const paths = sent.flatMap((item) => (item.path ? [item.path] : []));
  const { writes, enterAfterMs } = terminalSend(wire, paths);
  const nothing: Carried = { session, line, text: '', ids: [] };
  let carried = nothing;
  let at: LineFailure['at'] = 'all';
  try {
    for (const [index, data] of writes.entries()) {
      // The text goes first, the paths last.
      carried = { ...nothing, text: index === 0 ? text : '', ids: index === writes.length - 1 ? ids : [] };
      await write(data);
      drop(carried);
      at = 'part';
    }
    at = 'enter';
    carried = nothing;
    await wait(enterAfterMs);
    await write('\r');
    // This Enter ran whatever waited at the prompt.
    if (doubtOf(session)) forgetDoubt(session);
    return null;
  } catch (error) {
    keepDoubt({ ...carried, enter: at === 'enter' }, error);
    return { at, error };
  }
}

// Left out, not false, when nothing is on its way.
function setSending(key: string, sending: boolean | undefined) {
  update(key, (draft) => ({ ...draft, sending }));
}

/**
 * Send a session's draft, then Enter (`write` sends to the terminal and settles once the computer has it); what
 * was typed or attached meanwhile stays. Returns false when the draft is not ready or is on its way already;
 * throws, with what did not get there kept, when the computer cannot be reached. `sentAs` is what goes for the
 * text, when the session needs a word more than what was written.
 */
export async function sendDraft(sessionId: string, write: Write, { attach = true, wait = pause, sentAs = (text) => text }: { attach?: boolean; wait?: Wait; sentAs?: (text: string) => string } = {}): Promise<boolean> {
  const draft = getDraft(sessionId);
  if (draft.sending || !draftReady(draft, attach)) return false;
  const sent = attach ? draft.attachments : [];
  // Kept with the draft: the composer may be built again while the message is on its way.
  setSending(sessionId, true);
  try {
    const failed = await deliver({ session: sessionId, line: false, text: draft.text, sent, wire: sentAs(draft.text) }, write, wait);
    if (failed) throw failed.error;
    return true;
  } finally {
    setSending(sessionId, undefined);
  }
}

/**
 * Types what no field holds (a command of the Commands panel, an agent's interface's message), then Enter, as a Send:
 * the composers' Send waits for it, and with no answer it is in doubt. False while a Send is on its way.
 */
export async function sendText(sessionId: string, text: string, write: Write, wait: Wait = pause): Promise<boolean> {
  if (getDraft(sessionId).sending || getDraft(lineOf(sessionId)).sending) return false;
  setSending(sessionId, true);
  try {
    const failed = await deliver({ session: sessionId, line: false, text: '', sent: [], wire: text }, write, wait);
    if (failed) throw failed.error;
    return true;
  } finally {
    setSending(sessionId, undefined);
  }
}

/**
 * Send a session's terminal line and attachments, as sendDraft does a draft. Null when all got there, or when the
 * line is on its way already.
 */
export async function sendLine(sessionId: string, write: Write, { attach = true, wait = pause }: { attach?: boolean; wait?: Wait } = {}): Promise<LineFailure | null> {
  const key = lineOf(sessionId);
  const { text, sending } = getDraft(key);
  if (sending) return null;
  const sent = attach ? getDraft(sessionId).attachments : [];
  setSending(key, true);
  try {
    return await deliver({ session: sessionId, line: true, text, sent, wire: text }, write, wait);
  } finally {
    setSending(key, false);
  }
}
