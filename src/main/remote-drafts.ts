// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The unsaved text of a file for a paired device: read, kept, dropped and listed in the drafts of the computer's own
// editors (file-drafts.ts), under the same path, so that an edit begun on one goes on in the others. Only for a file the
// device may read and save: one of a project's folders (or Claude's plans), or one the Files tab lists.
//
// A device can be away for hours and come back with an old text. So it says which draft it last saw (`seen`), and one that
// another editor wrote since is neither written over nor dropped: the device asks its user.
//
// Devices are told that a draft changed by an id, not by its path, which could be one they may not see.

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { codeOf } from '../common/unknown-values';
import type { DraftPlace, FileDraft, FileDraftAnswer, FileDraftKept, ListedDraft } from '../../shared/src/remote/dto-drafts';
import type { Draft, DraftStore } from './file-drafts';
import { within } from './lsp/project-servers';
import { displayFolder } from './opened-files';
import { resolveProjectEntry } from './project-files';
import { allow, allowEvent } from './remote-api';
import { fields, isPath, isRelative, isString, isText, optional, type Check } from './remote-checks';

/** The most text a device saves into a file, and so the most it keeps unsaved. */
const MAX_TEXT = 2_000_000;
export const isPlace: Check = (v) => fields({ root: isPath, relativePath: isRelative }, ['root', 'relativePath'])(v) || fields({ listed: isPath }, ['listed'])(v);
const isSeen = optional(isString(40));

allow('get-file-draft', [isPlace], { local: true });
allow('save-file-draft', [isPlace, fields({ content: isText(MAX_TEXT), base: isText(MAX_TEXT), seen: isSeen }, ['content', 'base'])], { local: true });
allow('drop-file-draft', [isPlace, isSeen], { local: true });
allow('list-file-drafts', [], { local: true });
// Kept or dropped, on the computer or by another device: which file (its id), and whether it still has unsaved text.
allowEvent('file-draft-changed');

/** What the computer's windows are told of a draft (ipc/drafts.ts). */
export interface DraftChange {
  filePath: string;
  state: 'dirty' | 'clean';
  content?: string;
  base?: string;
}

export interface RemoteDraftsDeps {
  drafts: Pick<DraftStore, 'get' | 'set' | 'remove' | 'list'>;
  /** The folders whose files a device reads and saves. */
  roots: () => string[];
  /** Whether the Files tab lists this file. */
  isListed: (filePath: string) => boolean;
  /** Tells every window and device. */
  tell: (change: DraftChange) => void;
}

const REFUSED = { ok: false, error: 'Not a file this device can read' } as const;
const CHANGED = { ok: false, code: 'CHANGED', error: 'This file has newer unsaved changes, made elsewhere' } as const;

/** What names a file to the devices. */
export const draftId = (filePath: string): string => crypto.createHash('sha256').update(filePath).digest('hex').slice(0, 32);

/** The paths an editor may have kept the draft of this file under, the one of the project's editor first; null outside the folder. */
function pathsInProject(root: string, relativePath: string): string[] | null {
  const named = path.join(root, relativePath);
  try {
    return [...new Set([resolveProjectEntry(root, relativePath).resolved, named])];
  } catch (err) {
    // A file that is gone: its unsaved text is still the user's.
    return codeOf(err) === 'ENOENT' && within(root, named) ? [named] : null;
  }
}

/** The paths of a file the device may read, the real one first; none for any other. */
function pathsOf({ roots, isListed }: Pick<RemoteDraftsDeps, 'roots' | 'isListed'>, place: DraftPlace): string[] {
  if ('listed' in place) return [place.listed].filter(isListed);
  return (roots().includes(place.root) && pathsInProject(place.root, place.relativePath)) || [];
}

/** Where a file the device may read is; null for any other. */
export const pathOfPlace = (deps: Pick<RemoteDraftsDeps, 'roots' | 'isListed'>, place: DraftPlace): string | null => pathsOf(deps, place)[0] ?? null;

/** The draft of a file, and the path it is or would be kept under; null when the device may not read the file. */
function findDraft(deps: RemoteDraftsDeps, place: DraftPlace): { filePath: string; draft: Draft | null } | null {
  const paths = pathsOf(deps, place);
  const [first] = paths;
  if (first === undefined) return null;
  for (const filePath of paths) {
    const draft = deps.drafts.get(filePath);
    if (draft) return { filePath, draft };
  }
  return { filePath: first, draft: null };
}

/** An older draft has no date: it is named all the same. */
const stampOf = (draft: Draft | null): string | null => (draft ? draft.updatedAt || 'undated' : null);

/** How a device names a file: by the deepest folder that holds it, or as the Files tab lists it; null when it may not read it. */
function placeOf({ roots, isListed }: RemoteDraftsDeps, filePath: string): DraftPlace | null {
  const [root] = roots()
    .filter((folder) => within(folder, filePath))
    .sort((a, b) => b.length - a.length);
  const relativePath = root && path.relative(root, filePath).split(path.sep).join('/');
  if (root && relativePath && pathsInProject(root, relativePath)) return { root, relativePath };
  return isListed(filePath) ? { listed: filePath } : null;
}

function getDraft(deps: RemoteDraftsDeps, place: DraftPlace): FileDraftAnswer {
  const found = findDraft(deps, place);
  if (!found) return REFUSED;
  const { filePath, draft } = found;
  if (draft && Math.max(draft.content.length, draft.base.length) > MAX_TEXT) return { ok: false, code: 'TOO_LARGE', error: 'The unsaved changes of this file are too large to send' };
  return { ok: true, id: draftId(filePath), draft: draft && { content: draft.content, base: draft.base, stamp: String(stampOf(draft)) } };
}

function saveDraft(deps: RemoteDraftsDeps, place: DraftPlace, { content, base, seen = null }: Omit<FileDraft, 'stamp'> & { seen?: string | null }): FileDraftKept {
  const found = findDraft(deps, place);
  if (!found) return REFUSED;
  const { filePath, draft } = found;
  if (stampOf(draft) !== seen) return CHANGED;
  const kept = deps.drafts.set(filePath, { content, base });
  if (!kept.ok) return kept;
  deps.tell({ filePath, state: 'dirty', content, base });
  return { ok: true, stamp: stampOf(deps.drafts.get(filePath)) };
}

/** What is unsaved goes: the device saved it, or its user chose to lose it. The other editors then show the file as it is on disk. */
async function dropDraft(deps: RemoteDraftsDeps, place: DraftPlace, seen: string | null): Promise<FileDraftKept> {
  const found = findDraft(deps, place);
  if (!found) return REFUSED;
  const { filePath, draft } = found;
  if (!draft) return { ok: true, stamp: null };
  if (stampOf(draft) !== seen) return CHANGED;
  // Read before it is dropped, off the main thread: with no text of the file the other editors stay as they are.
  const content = await fs.promises.readFile(filePath, 'utf8').catch(() => null);
  if (stampOf(deps.drafts.get(filePath)) !== seen) return CHANGED;
  deps.drafts.remove(filePath);
  deps.tell({ filePath, state: 'clean', ...(content !== null && { content }) });
  return { ok: true, stamp: null };
}

/** The files with unsaved text a device may open; the others are not counted either. */
async function listDrafts(deps: RemoteDraftsDeps): Promise<ListedDraft[]> {
  return (await deps.drafts.list()).flatMap(({ filePath, updatedAt, exists, unreachable }) => {
    const place = placeOf(deps, filePath);
    return place ? [{ id: draftId(filePath), place, filename: path.basename(filePath), displayPath: displayFolder(filePath, os.homedir()), updatedAt: updatedAt ?? null, exists, ...(unreachable && { unreachable }) }] : [];
  });
}

/** The local methods for createRemoteApi. */
export function createRemoteDrafts(deps: RemoteDraftsDeps) {
  return {
    'get-file-draft': (_client: unknown, place: DraftPlace) => getDraft(deps, place),
    'save-file-draft': (_client: unknown, place: DraftPlace, draft: Omit<FileDraft, 'stamp'> & { seen?: string | null }) => saveDraft(deps, place, draft),
    'drop-file-draft': (_client: unknown, place: DraftPlace, seen?: string | null) => dropDraft(deps, place, seen ?? null),
    'list-file-drafts': () => listDrafts(deps),
  };
}
