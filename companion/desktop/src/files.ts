// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import fs from 'node:fs';
import path from 'node:path';

import type { FileRef } from '../../src/shell/contract';
import { replaceFile } from './replace-file';

// The files the app may touch: inside a root named here, never anywhere else.
// The app says "cache, downloads/report.pdf"; where that is on the disk stays
// on this side. A folder the user picks becomes a root of its own.

export function createFiles({ document, cache }: { document: string; cache: string }) {
  const roots = new Map<string, string>([
    ['document', document],
    ['cache', cache],
  ]);
  // What a run before left behind: copies on their way somewhere else.
  fs.rmSync(cache, { recursive: true, force: true });
  for (const dir of [document, cache]) fs.mkdirSync(dir, { recursive: true });

  /** Where `ref` is on the disk; throws outside its root, through a link too. */
  function where(ref: FileRef): string {
    const root = roots.get(String(ref?.root));
    if (!root || typeof ref.path !== 'string' || ref.path.includes('\0')) throw new Error('Unknown folder');
    const target = path.resolve(root, ref.path);
    if (!inside(root, target)) throw new Error('Outside the folder');
    // The nearest part that exists must really be in the root, not a link out of it.
    let existing = target;
    while (existing !== root && !fs.existsSync(existing)) existing = path.dirname(existing);
    if (!inside(fs.realpathSync(root), fs.realpathSync(existing))) throw new Error('Outside the folder');
    return target;
  }

  return {
    where,
    /** Makes a folder the user picked a root; the same one gets the same name. */
    grant(dir: string): string {
      for (const [name, known] of roots) if (known === dir) return name;
      const name = `picked-${roots.size}`;
      roots.set(name, dir);
      return name;
    },
    exists: (ref: FileRef) => fs.existsSync(where(ref)),
    size: (ref: FileRef) => fs.statSync(where(ref)).size,
    list: (ref: FileRef) => fs.readdirSync(where(ref), { withFileTypes: true }).map((entry) => ({ name: entry.name, folder: entry.isDirectory() })),
    makeFolder(ref: FileRef) {
      fs.mkdirSync(where(ref), { recursive: true });
    },
    remove(ref: FileRef) {
      // Only what the app made itself: never in a folder of the user's.
      if (ref.root !== 'document' && ref.root !== 'cache') throw new Error('Not in this folder');
      if (!ref.path) throw new Error('Not the whole folder');
      fs.rmSync(where(ref), { recursive: true, force: true });
    },
    rename(ref: FileRef, name: string) {
      if (path.basename(name) !== name || name === '.' || name === '..') throw new Error('Not a file name');
      const from = where(ref);
      const to = where({ root: ref.root, path: path.join(path.dirname(ref.path), name) });
      if (fs.existsSync(to)) throw new Error('A file of that name is already there');
      fs.renameSync(from, to);
    },
    readText: (ref: FileRef) => fs.readFileSync(where(ref), 'utf8'),
    writeText(ref: FileRef, text: string) {
      // Whole or not at all: the preferences and the theme are read at the next start.
      const target = where(ref);
      const part = `${target}.part`;
      fs.writeFileSync(part, text);
      replaceFile(part, target);
    },
    async write(ref: FileRef, content: { text: string } | { base64: string }, append: boolean) {
      const bytes = 'text' in content ? Buffer.from(content.text, 'utf8') : Buffer.from(content.base64, 'base64');
      await fs.promises.writeFile(where(ref), bytes, { flag: append ? 'a' : 'w' });
    },
    async read(ref: FileRef, offset: number, length: number): Promise<Uint8Array> {
      const handle = await fs.promises.open(where(ref), 'r');
      try {
        const buffer = Buffer.alloc(Math.max(0, Math.min(length, 16 * 1024 * 1024)));
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
        return new Uint8Array(buffer.subarray(0, bytesRead));
      } finally {
        await handle.close();
      }
    },
    /** Never over a file that is there: the app picked a free name a moment ago. */
    async copy(from: FileRef, to: FileRef) {
      await fs.promises.copyFile(where(from), where(to), fs.constants.COPYFILE_EXCL);
    },
  };
}

function inside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}
