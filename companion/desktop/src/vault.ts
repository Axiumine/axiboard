// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import fs from 'node:fs';

import { replaceFile } from './replace-file';

// The keys of the paired computers, each encrypted by the system's keychain
// (Electron's safeStorage: the Keychain, DPAPI, libsecret). On a Linux with no
// keychain Electron would write them with a password everyone knows: the
// screens say so before pairing (`secure`).

export interface Cipher {
  encrypt(text: string): Promise<string>;
  decrypt(text: string): Promise<string>;
}

export function createVault({ file, cipher }: { file: string; cipher: Cipher }) {
  function read(): Record<string, string> {
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw err;
    }
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' ? value as Record<string, string> : {};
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
  return {
    get: (key: string): Promise<string | null> => inTurn(async () => {
      const stored = read()[key];
      return typeof stored === 'string' ? cipher.decrypt(stored) : null;
    }),
    set: (key: string, value: string): Promise<void> => inTurn(async () => {
      const encrypted = await cipher.encrypt(value);
      write({ ...read(), [key]: encrypted });
    }),
    remove: (key: string): Promise<void> => inTurn(async () => {
      const values = read();
      if (!(key in values)) return;
      delete values[key];
      write(values);
    }),
  };
}
