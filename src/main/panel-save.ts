// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The window's own save of a file (save-file-for-panel): any path, unlike a phone's.
import type * as FsModule from 'fs';
import type * as PathModule from 'path';
import { saveProjectFile } from './remote-files';

export interface PanelSaveOptions {
  /** Unsaved text kept for a file that is gone is written back, into a folder still there. */
  create?: boolean;
  /** The version the panel read: the save writes only over that file. */
  expectedVersion?: string;
}

interface PanelSaveDeps {
  path: Pick<typeof PathModule, 'resolve' | 'dirname' | 'basename'>;
  fs: Pick<typeof FsModule, 'existsSync' | 'realpathSync' | 'writeFileSync'>;
}

/**
 * With an `expectedVersion` the save is a phone's (saveProjectFile): it writes only when the file still has
 * the bytes that were read, and otherwise answers CHANGED with the version now on disk, writing nothing.
 * A panel that sends none writes what it has.
 */
export function savePanelFile({ path, fs }: PanelSaveDeps, filePath: string, content: string, options: PanelSaveOptions | null | undefined): object {
  try {
    const resolved = path.resolve(filePath);
    const there = fs.existsSync(resolved);
    if (!there && !(options?.create === true && fs.existsSync(path.dirname(resolved)))) {
      return { ok: false, error: 'File does not exist' };
    }
    if (there && typeof options?.expectedVersion === 'string') {
      // Through a symbolic link to the file it points at, as a plain write does.
      const real = fs.realpathSync(resolved);
      return saveProjectFile(path.dirname(real), path.basename(real), content, options.expectedVersion);
    }
    fs.writeFileSync(resolved, content, 'utf8');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
