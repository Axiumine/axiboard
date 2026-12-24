// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The version a program says it is, asked without stopping the app, and the locators that ask it themselves. locateHc and
// locateCbm run `--version` on each candidate and wait for it (up to ten seconds each), which is right at the start and
// wrong in an open window: here they are given versions that were read before, and asked again until they miss none.
import { execFile } from 'node:child_process';

const VERSION_LIMIT_MS = 10_000;

/** What a program printed for `--version`; null when it did not start, failed or did not answer. */
export type ReadVersion = (file: string) => Promise<string | null>;

export const readVersion: ReadVersion = file => new Promise((resolve) => {
  execFile(file, ['--version'], { encoding: 'utf8', timeout: VERSION_LIMIT_MS, killSignal: 'SIGKILL', windowsHide: true }, (error, stdout) => {
    resolve(error ? null : stdout);
  });
});

/** The last x.y.z of a text: what a shell's own files print comes before what the program says. */
export function versionIn(text: string | null | undefined): string | undefined {
  return (text ?? '').match(/\d{1,9}\.\d{1,9}\.\d{1,9}/g)?.at(-1);
}

/** What a locator found, and what each program it looked at said. */
export interface Located<T> {
  found: T | null;
  said: (string | null)[];
}

/** `locate`, with the versions read aside; `exec` is what it runs a program with. */
export async function locateAside<T>(locate: (exec: (file: string) => string) => T | null, read: ReadVersion = readVersion): Promise<Located<T>> {
  const said = new Map<string, string | null>();
  for (;;) {
    const missing = new Set<string>();
    const found = locate((file) => {
      const answer = said.get(file);
      if (answer === undefined) missing.add(file);
      if (!answer) throw new Error('This program has not said its version.');
      return answer;
    });
    if (missing.size === 0) return { found, said: [...said.values()] };
    await Promise.all([...missing].map(async (file) => { said.set(file, await read(file)); }));
  }
}
