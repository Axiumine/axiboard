// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { create } from 'zustand';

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
  /** A terminal line on its way (sendLine). */
  sending?: boolean;
};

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

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Send a session's draft: the text, the attachments' paths on the computer
 * as one bracketed paste, then Enter a moment later (`write` sends to the
 * terminal and settles once the computer has it). Once the text and paths
 * are through, what was sent leaves the draft; anything typed or attached
 * meanwhile stays. Returns false when the draft is not ready; throws, with
 * the draft kept, when the computer cannot be reached. `sentAs` is what goes
 * for the text, when the session needs a word more than what was written.
 */
export async function sendDraft(sessionId: string, write: (data: string) => Promise<unknown>, { attach = true, wait = pause, sentAs = (text) => text }: { attach?: boolean; wait?: (ms: number) => Promise<void>; sentAs?: (text: string) => string } = {}): Promise<boolean> {
  const draft = getDraft(sessionId);
  if (!draftReady(draft, attach)) return false;
  const sent = attach ? draft.attachments : [];
  const sentIds = new Set(sent.map((item) => item.id));
  const { writes, enterAfterMs } = terminalSend(
    sentAs(draft.text),
    sent.flatMap((item) => (item.path ? [item.path] : [])),
  );
  for (const data of writes) await write(data);
  update(sessionId, (current) => ({
    text: current.text === draft.text ? '' : current.text,
    attachments: current.attachments.filter((item) => !sentIds.has(item.id)),
  }));
  await wait(enterAfterMs);
  await write('\r');
  return true;
}

/** What did not get to the computer of a terminal's line: all of it, a part of it, or its Enter alone. */
export type LineFailure = { at: 'all' | 'part' | 'enter'; error: unknown };

// What was typed in the field meanwhile stays after what was sent; a line changed otherwise stays whole.
function dropSentText(key: string, sent: string) {
  update(key, (draft) => ({ ...draft, text: draft.text.startsWith(sent) ? draft.text.slice(sent.length) : draft.text }));
}

function setSending(key: string, sending: boolean) {
  update(key, (draft) => ({ ...draft, sending }));
}

/**
 * Send a session's terminal line and attachments, as sendDraft does a draft,
 * but what the computer has leaves the field write by write: sending again never
 * types it twice. Null when all got there, or when the line is on its way already.
 */
export async function sendLine(sessionId: string, write: (data: string) => Promise<unknown>, { attach = true, wait = pause }: { attach?: boolean; wait?: (ms: number) => Promise<void> } = {}): Promise<LineFailure | null> {
  const key = lineOf(sessionId);
  const { text, sending } = getDraft(key);
  if (sending) return null;
  const sent = attach ? getDraft(sessionId).attachments : [];
  const sentIds = new Set(sent.map((item) => item.id));
  const { writes, enterAfterMs } = terminalSend(
    text,
    sent.flatMap((item) => (item.path ? [item.path] : [])),
  );
  let at: LineFailure['at'] = 'all';
  setSending(key, true);
  try {
    for (const [index, data] of writes.entries()) {
      await write(data);
      // The text goes first, the paths last.
      if (index === 0 && text) dropSentText(key, text);
      if (index === writes.length - 1) updateDraftAttachments(sessionId, (items) => items.filter((item) => !sentIds.has(item.id)));
      at = 'part';
    }
    at = 'enter';
    await wait(enterAfterMs);
    await write('\r');
    return null;
  } catch (error) {
    return { at, error };
  } finally {
    setSending(key, false);
  }
}
