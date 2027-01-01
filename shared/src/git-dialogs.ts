// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the action dialogs of the History start from and check: their defaults, the names they take, the next tag's
// name, and the commit that can be dropped.
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.

/** What a dialog starts with until the user's preferences say otherwise. */
const GIT_DIALOG_DEFAULTS = {
  referenceInputSpaceSubstitution: 'none',
  addTag: { type: 'lightweight', pushToRemote: false },
  createBranch: { checkOut: false },
  cherryPick: { noCommit: false, recordOrigin: false },
  merge: { noFastForward: true, noCommit: false, squashCommits: false, squashMessageFormat: 'default' },
  pullBranch: { noFastForward: false, squashCommits: false, squashMessageFormat: 'default' },
  rebase: { ignoreDate: true, launchInteractiveRebase: false },
  resetCurrentBranchToCommit: { mode: 'mixed' },
  resetUncommittedChanges: { mode: 'mixed' },
  stashUncommittedChanges: { includeUntracked: true },
  applyStash: { reinstateIndex: false },
  popStash: { reinstateIndex: false },
  deleteBranch: { forceDelete: false },
  fetchIntoLocalBranch: { forceFetch: false },
  fetchRemote: { prune: false, pruneTags: false },
  cleanUntracked: { removeDirectories: false },
  pushBranch: { setUpstream: true, force: 'none' },
};

/** The spaces of a name being typed, as the "reference input" preference says. */
function substituteSpaces(text: string, mode?: string): string {
  if (mode === 'hyphen') return text.replace(/ /g, '-');
  if (mode === 'underscore') return text.replace(/ /g, '_');
  return text;
}

const isControl = (char: string): boolean => char < ' ' || char === '\u007f';

/** What a reference name may not hold. */
function refCharacterError(name: string): string | null {
  if (Array.from(name).some(isControl)) return 'Name cannot contain control characters.';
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
 * Best-effort client-side subset of `git check-ref-format --branch`, for fast feedback only: the computer checks the
 * name again.
 */
function validateRefName(name: string): string | null {
  if (!name) return 'Name is required.';
  return refCharacterError(name) || refShapeError(name);
}

/** The same for a remote's name. */
function validateRemoteName(name: string): string | null {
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
  return { prefix: String(m[1]), lead: Number(m[2]), rest };
}

/**
 * Best-effort "next tag" for the Add Tag dialog's Name: of the tag names that start with a number (after a prefix
 * without one, as "v2.0"), the highest one's number goes up by one ("v3.0"). '' when no tag has that shape.
 */
function suggestNextTagName(existingNames: readonly (string | null | undefined)[] | null | undefined): string {
  let best: { prefix: string; lead: number; rest: string } | null = null;
  for (const name of existingNames || []) {
    const numbered = numberedName(name || '');
    if (numbered && (!best || numbered.lead > best.lead)) best = numbered;
  }
  return best ? `${best.prefix}${best.lead + 1}${best.rest}` : '';
}

type DroppableCommit = { parents?: string[] | undefined; children?: { parents?: string[] | undefined }[] | undefined };

/** Drop… needs exactly one non-merge child, and a parent of its own to rebase onto (a root commit has none). */
function commitDropVisible(commit: DroppableCommit | null | undefined): boolean {
  if (!commit) return false;
  const parents = commit.parents || [];
  if (parents.length === 0) return false; // root commit — nothing to rebase onto
  if (parents.length >= 2) return false; // merge commit
  const children = commit.children || [];
  if (children.length !== 1) return false;
  return children.every((child) => (child.parents || []).length < 2);
}

export { GIT_DIALOG_DEFAULTS, substituteSpaces, validateRefName, validateRemoteName, suggestNextTagName, commitDropVisible };
