// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The name of a branch or a tag as it is written in a form: its spaces, why git would not take it, and the name a new
// tag starts from.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import { textOf } from './text-of';

/** The spaces of a name, as the preference says ("none" leaves them, and the name is then refused). */
function substituteSpaces(text: string, mode?: string): string {
  if (mode === 'hyphen') return text.replace(/ /g, '-');
  if (mode === 'underscore') return text.replace(/ /g, '_');
  return text;
}

/** What a reference name may not hold. */
function refCharacterError(name: string): string | null {
  // eslint-disable-next-line no-control-regex -- control characters are what it looks for
  if (/[\x00-\x1f\x7f]/.test(name)) return 'Name cannot contain control characters.';
  if (name.includes('..')) return 'Name cannot contain "..".';
  if (name.includes('//')) return 'Name cannot contain "//".';
  if (/[ ~^:?*[\\]/.test(name)) return 'Name cannot contain a space or any of ~ ^ : ? * [ \\';
  return null;
}

/** How a reference name may not start, end or be. */
function refShapeError(name: string): string | null {
  if (name.startsWith('/') || name.endsWith('/')) return 'Name cannot start or end with "/".';
  if (name.startsWith('-')) return 'Name cannot start with "-".';
  if (name.endsWith('.') || name.endsWith('.lock')) return 'Name cannot end with "." or ".lock".';
  if (name === '@') return 'Name cannot be "@".';
  if (name.includes('@{')) return 'Name cannot contain "@{".';
  return null;
}

/**
 * Best-effort subset of `git check-ref-format --branch`, for fast feedback only: git itself is asked where the action
 * runs (git-actions-refs.ts), so this never needs to be exhaustive.
 */
function refNameError(name: string): string | null {
  if (!name) return 'Name is required.';
  return refCharacterError(name) || refShapeError(name);
}

/** The same for a remote's name, as git-actions.js's REMOTE_NAME_RE takes it. */
function remoteNameError(name: string): string | null {
  if (!name) return 'Name is required.';
  if (name.startsWith('-')) return 'Name cannot start with "-".';
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return 'Name can only contain letters, digits, "." "_" and "-".';
  return null;
}

/** A tag name as its prefix, the number after it and the rest; null with no number, or with a line end after it. */
function numberedName(name: string): { prefix: string; lead: number; rest: string } | null {
  const m = /^(\D*)(\d+)/.exec(name);
  if (!m) return null;
  const rest = name.slice(m[0].length);
  if (/[\n\r\u2028\u2029]/.test(rest)) return null;
  return { prefix: textOf(m[1]), lead: Number(m[2]), rest };
}

/**
 * The name a new tag starts from: of the tags with a number at the start (after a prefix without one, as in "v2.0"),
 * the highest with its first number raised by one and the rest as it is ("v2.0" gives "v3.0"). '' when no tag is so.
 */
function suggestNextTagName(existing: readonly (string | null | undefined)[] | null | undefined): string {
  let best: { prefix: string; lead: number; rest: string } | null = null;
  for (const name of existing || []) {
    const numbered = numberedName(name || '');
    if (numbered && (!best || numbered.lead > best.lead)) best = numbered;
  }
  return best ? `${best.prefix}${best.lead + 1}${best.rest}` : '';
}

export { substituteSpaces, refNameError, remoteNameError, suggestNextTagName };
