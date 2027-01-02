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
import { messageOf } from '../common/unknown-values';
import { isFilePath, parseDraft, readDraft, readDrafts, type Draft } from './file-drafts-files';
import { createDraftFollow, type FileActionResult } from './file-drafts-follow';

interface DraftListEntry {
  filePath: string;
  updatedAt: string | undefined;
  exists: boolean;
  unreachable?: true;
}
type DraftSetResult = { ok: true } | { ok: false; error: string };
interface DraftStore {
  get(filePath: unknown): Draft | null;
  set(filePath: unknown, input?: { content?: unknown; base?: unknown; eolChosen?: unknown }): DraftSetResult;
  remove(filePath: unknown): void;
  list(): Promise<DraftListEntry[]>;
  move(from: string, to: unknown): void;
  removeUnder(target: unknown): void;
  follow(result: FileActionResult | null | undefined): void;
  failed(): string[];
}

function createDraftStore({ dir, lookup = fileLookup }: { dir: string; lookup?: FileLookup }): DraftStore {
  // The drafts that could not be written, until one of the same file is, or it is dropped.
  const failed = new Set<string>();
  const index = createDraftIndex({ dir, parse: parseDraft, lookup });
  const fileFor = (filePath: string): string => path.join(dir, crypto.createHash('sha256').update(filePath).digest('hex') + '.json');

  function get(filePath: unknown): Draft | null {
    return isFilePath(filePath) ? readDraft(fileFor(filePath)) : null;
  }

  /** `content` is the unsaved text, `base` the file's text the edits started from, `eolChosen` a pick of its line ends. */
  function set(filePath: unknown, { content, base, eolChosen }: { content?: unknown; base?: unknown; eolChosen?: unknown } = {}): DraftSetResult {
    if (!isFilePath(filePath) || typeof content !== 'string') return { ok: false, error: 'Invalid draft' };
    const target = fileFor(filePath);
    const temp = `${target}.${process.pid}.tmp`;
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const picked = eolChosen === true ? { eolChosen } : {};
      const draft = { filePath, content, base: typeof base === 'string' ? base : '', ...picked, updatedAt: new Date().toISOString() };
      fs.writeFileSync(temp, JSON.stringify(draft), { mode: 0o600 });
      // In one step: a crash leaves the old draft or the new one, never half of one.
      fs.renameSync(temp, target);
      failed.delete(filePath);
      index.kept(filePath, draft.updatedAt);
      return { ok: true };
    } catch (err) {
      try {
        fs.rmSync(temp, { force: true });
      } catch {
        // The answer says what failed: a part that stays is written over by the next save.
      }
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
    } catch {
      // A draft that cannot be removed stays listed.
    }
  }

  const following = createDraftFollow({ all: () => readDrafts(dir), set, remove });
  return { get, set, remove, list: index.list, ...following, failed: () => [...failed] };
}

export { createDraftStore };
export type * from './file-drafts-files';
export type * from './file-drafts-follow';
export type { DraftStore, DraftListEntry, DraftSetResult };
