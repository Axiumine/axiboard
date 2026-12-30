// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What init() hands the Git Graph service, in one place, and the check of the arguments of its reads.

import type { GraphDb, GraphGit, GraphGitActions, GraphLogger, SendFn } from './git-graph-types';

class Given {
  declare db: GraphDb | null;
  declare log: GraphLogger;
  declare send: SendFn;
  declare git: GraphGit;
  /** git-graph-service.ts's lazy load of git-actions.ts, or the table init() was handed. */
  declare loadGitActions: () => GraphGitActions;
}

/** Filled by git-graph-service.ts: read at the time of use. */
export const graph = new Given();

export function store(): GraphDb {
  if (!graph.db) throw new TypeError('git-graph-service: not initialised with a db');
  return graph.db;
}

// --- Shared positional-argument validation for the read endpoints below ---
// Every rev/hash/remote read-endpoint argument here goes through the same
// discipline as git-actions.js's mutating whitelist — so this
// delegates to git-actions.js's real assertSafePositionalArg(value, kind)
// (the single choke point it defines for exactly this), falling back to an
// equivalent local baseline only if that module is unavailable (e.g. a
// stubbed gitActions in a unit test that doesn't care about this specific
// behaviour). This is intentionally the *same* function, not a second copy
// left to drift from it.
const HASH_RE = /^[0-9a-f]{4,40}$/i;
const REF_BASELINE_INVALID_RE = /\.\.|@\{|(^\/)|(\/$)|(\.lock$)/;
const isRefName = (value: string): boolean => !Array.from(value).some((c) => c < ' ' || c === '\x7f') && !REF_BASELINE_INVALID_RE.test(value);

function localAssertSafePositionalArg(value: unknown, kind: string): string {
  const label = kind;
  if (typeof value !== 'string' || value.length === 0) throw new Error(`${label}: a value is required`);
  if (value.includes('\0')) throw new Error(`${label}: must not contain a NUL byte`);
  if (value.startsWith('-')) throw new Error(`${label}: must not start with '-'`);
  if (kind === 'hash') {
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored, one character class of 4 to 40
    if (!HASH_RE.test(value)) throw new Error(`${label}: '${value}' is not a valid commit hash`);
  } else if (!isRefName(value)) {
    throw new Error(`${label}: '${value}' is not a valid reference name`);
  }
  return value;
}

function assertSafePositionalArg(value: unknown, kind: string): string {
  try {
    const shared = graph.loadGitActions().assertSafePositionalArg;
    if (typeof shared === 'function') return shared(value, kind);
  } catch {
    /* git-actions.js unavailable (or a test stub without it) — use the local baseline */
  }
  return localAssertSafePositionalArg(value, kind);
}

export function assertRev(value: unknown, label = 'revision'): string {
  return assertSafePositionalArg(value, label);
}

export function assertHash(value: unknown): string {
  return assertSafePositionalArg(value, 'hash');
}
