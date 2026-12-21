// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// file-drafts.js — the text an editor holds that is not saved to its file yet
// (src/renderer/views/viewer/viewer-panel.ts). One JSON file per draft in <data folder>/drafts,
// named after a hash of the file's path, so it is found again after a restart
// or a crash. Written for the owner alone: a draft of a local.sh holds
// what that file holds.

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createDraftIndex } from './draft-index';
import { fileLookup, type FileLookup } from './file-lookup';
import { fieldsOf, messageOf } from '../common/unknown-values';

const MAX_PATH_LENGTH = 4096;

interface Draft { filePath: string; content: string; base: string; updatedAt?: string }
interface DraftListEntry { filePath: string; updatedAt: string | undefined; exists: boolean; unreachable?: true }
type DraftSetResult = { ok: true } | { ok: false; error: string };
/** What a file action of the explorers (file-management.js) answers. */
interface FileActionResult {
  cancelled?: boolean;
  action?: string;
  filePath?: string;
  newFilePath?: string;
  changes?: Array<{ filePath?: string }>;
}
interface DraftStore {
  get(filePath: unknown): Draft | null;
  set(filePath: unknown, input?: { content?: unknown; base?: unknown }): DraftSetResult;
  remove(filePath: unknown): void;
  list(): Promise<DraftListEntry[]>;
  move(from: string, to: unknown): void;
  removeUnder(target: unknown): void;
  follow(result: FileActionResult | null | undefined): void;
  failed(): string[];
}

function isFilePath(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_PATH_LENGTH && path.isAbsolute(value);
}

/** The draft a file's text holds, or null when it is not one. */
function parseDraft(text: string): Draft | null {
  try {
    const { filePath, content, base, updatedAt } = fieldsOf(JSON.parse(text));
    if (!isFilePath(filePath) || typeof content !== 'string' || typeof base !== 'string') return null;
    return { filePath, content, base, ...(typeof updatedAt === 'string' ? { updatedAt } : {}) };
  } catch { return null; }
}

/** The draft a file holds, or null when it is not one. */
function readDraft(file: string): Draft | null {
  try { return parseDraft(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function createDraftStore({ dir, lookup = fileLookup }: { dir: string; lookup?: FileLookup }): DraftStore {
  // The drafts that could not be written, until one of the same file is, or it is dropped.
  const failed = new Set<string>();
  const index = createDraftIndex({ dir, parse: parseDraft, lookup });
  const fileFor = (filePath: string): string => path.join(dir, crypto.createHash('sha256').update(filePath).digest('hex') + '.json');

  function get(filePath: unknown): Draft | null {
    return isFilePath(filePath) ? readDraft(fileFor(filePath)) : null;
  }

  /** `content` is the unsaved text, `base` the file's text the edits started from. */
  function set(filePath: unknown, { content, base }: { content?: unknown; base?: unknown } = {}): DraftSetResult {
    if (!isFilePath(filePath) || typeof content !== 'string') return { ok: false, error: 'Invalid draft' };
    const target = fileFor(filePath);
    const temp = `${target}.${process.pid}.tmp`;
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const draft = { filePath, content, base: typeof base === 'string' ? base : '', updatedAt: new Date().toISOString() };
      fs.writeFileSync(temp, JSON.stringify(draft), { mode: 0o600 });
      // In one step: a crash leaves the old draft or the new one, never half of one.
      fs.renameSync(temp, target);
      failed.delete(filePath);
      index.kept(filePath, draft.updatedAt);
      return { ok: true };
    } catch (err) {
      try { fs.rmSync(temp, { force: true }); } catch {}
      failed.add(filePath);
      return { ok: false, error: messageOf(err) };
    }
  }

  function remove(filePath: unknown): void {
    if (!isFilePath(filePath)) return;
    failed.delete(filePath);
    try {
      fs.rmSync(fileFor(filePath), { force: true });
      index.dropped(filePath);
    } catch {}
  }

  function all(): Draft[] {
    let names: string[] = [];
    try { names = fs.readdirSync(dir); } catch { return []; }
    return names.filter(name => name.endsWith('.json')).map(name => readDraft(path.join(dir, name))).filter((draft): draft is Draft => draft !== null);
  }

  /** The drafts of `target`, or of the files under it when it is a folder, among `drafts` (all of them when none are given). */
  function under(target: unknown, drafts: Draft[] = all()): Draft[] {
    return isFilePath(target) ? drafts.filter(d => d.filePath === target || d.filePath.startsWith(target + path.sep)) : [];
  }

  /** A file or folder was renamed or moved: its drafts go with it. */
  function move(from: string, to: unknown): void {
    if (!isFilePath(to)) return;
    for (const draft of under(from)) {
      if (set(to + draft.filePath.slice(from.length), draft).ok) remove(draft.filePath);
    }
  }

  /** A file or folder went to the Trash: its unsaved edits are dropped, as the question said. */
  function removeUnder(target: unknown): void {
    removeAmong(target, all());
  }

  function removeAmong(target: unknown, drafts: Draft[]): void {
    for (const draft of under(target, drafts)) remove(draft.filePath);
  }

  /** What a file action of the explorers (file-management.js) means for the drafts. */
  function follow(result: FileActionResult | null | undefined): void {
    if (!result || result.cancelled) return;
    if (result.action === 'rename' || result.action === 'move') {
      if (result.filePath && result.newFilePath) move(result.filePath, result.newFilePath);
    } else if (result.action === 'trash') {
      removeUnder(result.filePath);
    } else if (result.action === 'trash-many') {
      // The drafts are read once for all the changes, not once for each.
      const changes = result.changes || [];
      const drafts = changes.length ? all() : [];
      for (const change of changes) removeAmong(change.filePath, drafts);
    }
  }

  return { get, set, remove, list: index.list, move, removeUnder, follow, failed: () => [...failed] };
}

export { createDraftStore };
export type { Draft, DraftStore, DraftListEntry, DraftSetResult, FileActionResult };
