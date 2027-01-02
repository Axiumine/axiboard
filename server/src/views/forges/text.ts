// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Small words and marks the views of GitHub, GitLab and the merge queue share.
import { relativeTime } from '@axiboard/shared/session-rows';
import { plainText } from '../../ui/plain-text';
import type { Tone } from '../../ui/tone';

/** The mark of a pull request or a merge request in a list, by its state. */
export const REQUEST_MARKS: Record<'open' | 'draft' | 'merged' | 'closed', { mark: string; tone: Tone }> = { open: { mark: '●', tone: 'ok' }, draft: { mark: '○', tone: 'muted' }, merged: { mark: '◆', tone: 'accent' }, closed: { mark: '✕', tone: 'danger' } };

/** "3m ago", "yesterday"; '' for no date. */
export const when = (iso: string | null | undefined, now = Date.now()): string => relativeTime(iso, now);

/** An answer without the ones that say they failed. */
export type Succeeded<T> = Exclude<T, { ok?: false; error?: string }>;

const succeeded = <T extends { ok?: boolean; error?: string }>(answer: T): answer is Succeeded<T> => answer.ok !== false && !answer.error;

/** The answer of a read, or an error with what the forge said (else `fallback`), so that what was read stays. */
export function answered<T extends { ok?: boolean; error?: string }>(answer: T, fallback: string): Succeeded<T> {
  if (!succeeded(answer)) throw new Error(answer.error || fallback);
  return answer;
}

/** The parts there are, joined: "ann · 3m ago". They are drawn, and many are others' words: plain text alone. */
export const joined = (...parts: (string | false | null | undefined)[]): string => plainText(parts.filter(Boolean).join(' · '));

export const plural = (count: number, word: string, many = `${word}s`): string => `${count} ${count === 1 ? word : many}`;

/** The last part of a folder's path, which names a repository. */
export const folderName = (folder: string): string => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder;

/** A text on one line, as a row of a list shows it. */
export const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();
