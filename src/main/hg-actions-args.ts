// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-actions-args.ts — what the page sends to a Mercurial action (hg-actions.ts), checked before hg sees it.
// The messages are those of git's actions (git-actions.ts), so the dialogs answer the same way.

import { assertHgArg } from './hg-exec';
import { isList } from '../common/unknown-values';

export type Params = Readonly<Record<string, unknown>>;

export const CONTROL_RE = /\p{Cc}/u;
const HASH_RE = /^[0-9a-f]{4,40}$/;
const REMOTE_NAME_RE = /^[A-Za-z0-9._-]+$/;
const SHELVE_NAME_RE = /^[^./\\][^/\\]*$/;
const URL_RE = /^(https?:\/\/|git:\/\/|ssh:\/\/|[\w.-]+@[\w.-]+:|\.{1,2}\/|\/|[A-Za-z]:[\\/])/;
const SCP_RE = /^[\w.-]+@[\w.-]+:/;
/** Names Mercurial keeps for itself, or reads as a revision number. */
const RESERVED_RE = /^(tip|null|\.|\d+)$/;

/** A value of the page that should be text; anything else is none. */
export const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A value that will be an argument of hg: a non-empty string that cannot read as an option. */
export function safeArg(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new Error(`${label}: a value is required`);
  if (value.includes('\0')) throw new Error(`${label}: must not contain a NUL byte`);
  if (value.startsWith('-')) throw new Error(`${label}: must not start with '-'`);
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the regexp has no repetition it can backtrack over; the rule fires on any test of a parameter
  if (CONTROL_RE.test(value)) throw new Error(`${label}: '${value}' is not a valid reference name`);
  return assertHgArg(value, label);
}

function shaped(value: unknown, label: string, shape: RegExp, what: string): string {
  const text = safeArg(value, label);
  if (!shape.test(text)) throw new Error(`${label}: '${text}' is not a valid ${what}`);
  return text;
}

export const hashArg = (value: unknown): string => shaped(value, 'hash', HASH_RE, 'commit hash');
export const remoteArg = (value: unknown): string => shaped(value, 'remote', REMOTE_NAME_RE, 'remote name');
export const shelveArg = (value: unknown): string => shaped(value, 'stash-ref', SHELVE_NAME_RE, 'stash reference');

/** The name of a bookmark or tag about to be made. */
export function newNameArg(value: unknown): string {
  const name = safeArg(value, 'ref');
  if (name !== name.trim() || name.includes(':') || RESERVED_RE.test(name)) throw new Error(`'${name}' is not a valid reference name`);
  return name;
}

/** The remotes a dialog ticked, each checked; none when it sent no list. */
export function remoteList(value: unknown): string[] {
  return isList(value) ? value.map(remoteArg) : [];
}

/** A remote's address, on one line: it is written into .hg/hgrc. */
export function urlArg(value: unknown): string {
  if (typeof value !== 'string' || CONTROL_RE.test(value) || !URL_RE.test(value)) {
    throw new Error(`'${String(value)}' is not a recognized remote URL`);
  }
  if (SCP_RE.test(value)) throw new Error(`Mercurial reads '${value}' as a local folder: write the address as ssh://host/path.`);
  return value;
}
