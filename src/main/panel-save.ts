// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The window's own save of a file (save-file-for-panel): any path, unlike a phone's.
import { isUtf8 } from 'node:buffer';
import type * as FsModule from 'fs';
import type * as PathModule from 'path';
import { messageOf } from '../common/unknown-values';
import { ownWrite } from './agent-setup/own-writes';
import { sha1Hex } from './project-files';
import { NOT_UTF8 } from './text-bytes';
import { keepLineEnds } from './text-line-ends';
import { changedAnswer, saveText } from './versioned-save';

export interface PanelSaveOptions {
  /** Unsaved text kept for a file that is gone is written back, into a folder still there. */
  create?: boolean;
  /** The version the panel read: the save writes only over that file. */
  expectedVersion?: string;
}

interface PanelSaveDeps {
  path: Pick<typeof PathModule, 'resolve' | 'dirname' | 'basename'>;
  fs: Pick<typeof FsModule, 'existsSync' | 'readFileSync' | 'realpathSync' | 'writeFileSync'>;
}

/**
 * With an `expectedVersion` the save writes only when the file still has the bytes that were read, and
 * otherwise answers CHANGED with the version now on disk, writing nothing; the text has no size limit, as a
 * plain write has none. With `create` it makes the file again, and answers CHANGED when the file has come back
 * meanwhile. A panel that sends neither writes what it has.
 */
export function savePanelFile(deps: PanelSaveDeps, filePath: string, content: string, options: PanelSaveOptions | null | undefined): object {
  return ownWrite([filePath], () => save(deps, { filePath, content }, options));
}

/** A save with no version: never over bytes that were shown as marks, which it would write in their place. */
function writePlain(fs: PanelSaveDeps['fs'], resolved: string, content: string): object {
  const current = fs.readFileSync(resolved);
  if (!isUtf8(current)) return { ok: false, error: NOT_UTF8 };
  fs.writeFileSync(resolved, keepLineEnds(current.toString('utf8'), content), 'utf8');
  return { ok: true };
}

function save({ path, fs }: PanelSaveDeps, { filePath, content }: { filePath: string; content: string }, options: PanelSaveOptions | null | undefined): object {
  try {
    const resolved = path.resolve(filePath);
    const there = fs.existsSync(resolved);
    if (options?.create === true && (there || fs.existsSync(path.dirname(resolved)))) {
      if (there) return changedAnswer(fs.readFileSync(resolved));
      fs.writeFileSync(resolved, content, { encoding: 'utf8', flag: 'wx' }); // never over one that came back just now
      return { ok: true, version: sha1Hex(Buffer.from(content, 'utf8')) };
    }
    if (!there) return { ok: false, error: 'File does not exist' };
    if (typeof options?.expectedVersion === 'string') {
      // Through a symbolic link to the file it points at, as a plain write does.
      const real = fs.realpathSync(resolved);
      return saveText(real, content, options.expectedVersion);
    }
    return writePlain(fs, resolved, content);
  } catch (err) {
    return { ok: false, error: messageOf(err) };
  }
}
