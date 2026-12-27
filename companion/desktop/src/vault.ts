// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import fs from 'node:fs';

import { replaceFile } from './replace-file';

// The keys of the paired computers, each sealed by the app's secret box
// (src/main/secret-box.ts of the desktop app, which Axiboard Remote shares): the
// system's keychain through Electron's safeStorage (the Keychain, DPAPI,
// libsecret), or, in a build made on a Mac, a key of the app that
// /usr/bin/security keeps. On a Linux with no keychain Electron would write
// them with a password everyone knows: the screens say so before pairing
// (`secure`). A key sealed in the other mode is read in the mode that sealed it
// and sealed again in the build's, once it has been read.

export interface Cipher {
  seal(text: string): Promise<string>;
  open(stored: string): Promise<{ plain: string; reseal: boolean }>;
}

export function createVault({ file, cipher, warn }: { file: string; cipher: Cipher; warn: (message: string) => void }) {
  function read(): Record<string, string> {
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw err;
    }
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' ? (value as Record<string, string>) : {};
  }
  function write(values: Record<string, string>) {
    const part = `${file}.part`;
    fs.writeFileSync(part, JSON.stringify(values), { mode: 0o600 });
    replaceFile(part, file);
  }
  // One change at a time: each reads the whole file and writes it back.
  let last: Promise<unknown> = Promise.resolve();
  function inTurn<T>(run: () => Promise<T>): Promise<T> {
    const done = last.then(run, run);
    last = done.catch(() => {});
    return done;
  }
  // Seals a key again in the build's mode, outside the turn (the system may ask the user before it answers), and writes it only if
  // the file still holds what was read. A failure leaves the key as it was.
  async function sealAgain(key: string, old: string, plain: string) {
    try {
      const fresh = await cipher.seal(plain);
      await inTurn(async () => {
        const values = read();
        if (values[key] === old) write({ ...values, [key]: fresh });
      });
    } catch (err) {
      warn(`A key of a paired computer could not be sealed again: ${(err as Error).message}`);
    }
  }
  return {
    get: (key: string): Promise<string | null> =>
      inTurn(async () => {
        const stored = read()[key];
        if (typeof stored !== 'string') return null;
        const opened = await cipher.open(stored);
        if (opened.reseal) void sealAgain(key, stored, opened.plain);
        return opened.plain;
      }),
    set: (key: string, value: string): Promise<void> =>
      inTurn(async () => {
        const sealed = await cipher.seal(value);
        write({ ...read(), [key]: sealed });
      }),
    remove: (key: string): Promise<void> =>
      inTurn(async () => {
        const values = read();
        if (!(key in values)) return;
        delete values[key];
        write(values);
      }),
  };
}
