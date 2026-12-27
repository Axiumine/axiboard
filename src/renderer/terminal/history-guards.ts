// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What terminal-history reads back from localStorage: the saved tails, and the raw terminals to reopen. Looked at, not asserted.
import { isObject, isRecord } from '../../common/unknown-values';
import type { TerminalSession } from './terminal-entries';

/** The saved tails, by session id: what localStorage holds, so a tail may be missing and savedAt be any of these. */
export type HistoryStore = Record<string, { text: string; savedAt?: number | string } | undefined>;

/** The store as terminal-history wrote it: an object by session id. */
export const isHistoryStore = (value: unknown): value is HistoryStore => isRecord(value);

/** A saved row that may be a session's record: an object; its fields are checked when the record is made. */
export const isSessionRow = (row: unknown): row is Partial<TerminalSession> => isObject(row);
