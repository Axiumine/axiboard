// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Send, in the notification center: a text and files from one device to others,
// the computer among them. Its limits, who can receive, and the words for it,
// the same on the desktop and on the phone. The files wait on the computer
// (src/main/sent-files.ts), which checks every limit again. No DOM, no Node.

import type { SentFile } from './notifications-model';

/** The computer, as one that sends or receives. A paired device goes by the id its pairing gave it. */
const DESKTOP = 'desktop';

const MB = 1024 * 1024;
const MAX_SENT_FILE_BYTES = 500 * MB;
/**
 * A file travels in pieces this big. The computer encrypts them on the thread
 * that answers its windows too: with 2 MB each one held it for some 150 ms, with
 * these for less than 20, and a file came faster.
 */
const SENT_PIECE_BYTES = 512 * 1024;
const MAX_SENT_FILES = 20;
const MAX_SENT_TEXT = 10_000;

/** One that can be sent to. An app from before Send is not `ready`: it would not know what came. */
type SendTarget = { id: string; name: string; online: boolean; ready: boolean };

/** Who gets it: these, or every one that is ready but the sender. */
type SendTo = 'all' | string[];

/** The answer to a send: how many it went to, or why it did not go. */
type SendAnswer = { sent: number } | { error: string };

/** The system's notification has room for a few lines. */
const SUMMARY_LENGTH = 200;

/** The notification's first line, where it arrives. */
function sentTitle(from: string): string {
  return `From ${from}`;
}

/** Files in a word or two: the name of the only one, else how many. */
function filesText(files: readonly Pick<SentFile, 'name'>[]): string {
  const first = files.at(0);
  if (!first) return '';
  return files.length === 1 ? first.name : `${files.length} files`;
}

/** What was sent, in the few words a system notification shows. */
function sentSummary(text: string, files: readonly Pick<SentFile, 'name'>[]): string {
  const words = text.replace(/\s+/g, ' ').trim();
  const short = words.length > SUMMARY_LENGTH ? `${words.slice(0, SUMMARY_LENGTH - 1)}…` : words;
  return [short, filesText(files)].filter(Boolean).join(' · ');
}

/** Why a file cannot be sent; '' when it can. */
function fileProblem({ name, size }: Pick<SentFile, 'name' | 'size'>): string {
  return size > MAX_SENT_FILE_BYTES ? `${name} is larger than ${MAX_SENT_FILE_BYTES / MB} MB` : '';
}

/** Why it cannot go as it is; '' when it can. */
function sendProblem({ to, text, files }: { to: SendTo; text: string; files: readonly Pick<SentFile, 'name' | 'size'>[] }): string {
  if (!text.trim() && !files.length) return 'Write something or add a file';
  if (text.length > MAX_SENT_TEXT) return `The text is longer than ${MAX_SENT_TEXT.toLocaleString('en')} characters`;
  if (files.length > MAX_SENT_FILES) return `No more than ${MAX_SENT_FILES} files at a time`;
  return files.map(fileProblem).find(Boolean) ?? (to.length ? '' : 'Choose who to send it to');
}

/** The choice after a click on a device: alone when it was everyone, else added or taken away. */
function pickTarget(to: SendTo, id: string): string[] {
  if (to === 'all') return [id];
  return to.includes(id) ? to.filter((one) => one !== id) : [...to, id];
}

/** What is said beside a device that will not get it at once; '' for one that will. */
function targetNote({ online, ready }: SendTarget): string {
  if (!ready) return 'Update the app to receive';
  return online ? '' : 'Offline: gets it when it connects';
}

export type { SendTarget, SendTo, SendAnswer };

export { DESKTOP, MAX_SENT_FILE_BYTES, SENT_PIECE_BYTES, MAX_SENT_FILES, MAX_SENT_TEXT, sentTitle, filesText, sentSummary, fileProblem, sendProblem, pickTarget, targetNote };
