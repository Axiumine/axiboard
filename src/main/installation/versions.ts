// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The version a program says it is, asked without stopping the app, and the locators that ask it themselves. locateHc and
// locateCbm run `--version` on each candidate and wait for it (up to ten seconds each), which is right at the start and
// wrong in an open window: here they are given versions that were read before, and asked again until they miss none.
import { execFile } from 'node:child_process';
import type { InstallationFinding } from '../../../shared/src/installation';

const VERSION_LIMIT_MS = 10_000;

/** A program that took too long: nothing is known of it, least of all that it is broken. */
export const LATE: InstallationFinding = { state: 'unknown', text: 'It did not say its version within 10 seconds. The computer may be busy: check again.' };

/** What a program printed for `--version`: null when it did not start or failed, or when it was late. */
export interface Said {
  text: string | null;
  isLate: boolean;
}

export type ReadVersion = (file: string) => Promise<Said>;

export const readVersion = (file: string, limitMs = VERSION_LIMIT_MS): Promise<Said> =>
  new Promise((resolve) => {
    execFile(file, ['--version'], { encoding: 'utf8', timeout: limitMs, killSignal: 'SIGKILL', windowsHide: true }, (error, stdout) => {
      resolve(error ? { text: null, isLate: error.killed === true } : { text: stdout, isLate: false });
    });
  });

/** The last x.y.z of a text: what a shell's own files print comes before what the program says. */
export function versionIn(text: string | null | undefined): string | undefined {
  return (text ?? '').match(/\d{1,9}\.\d{1,9}\.\d{1,9}/g)?.at(-1);
}

/** What a locator found, and what each program it looked at said. */
export interface Located<T> {
  found: T | null;
  said: Said[];
}

/** `locate`, with the versions read aside; `exec` is what it runs a program with. */
export async function locateAside<T>(locate: (exec: (file: string) => string) => T | null, read: ReadVersion = readVersion): Promise<Located<T>> {
  const said = new Map<string, Said>();
  for (;;) {
    const missing = new Set<string>();
    const found = locate((file) => {
      const answer = said.get(file);
      if (answer === undefined) missing.add(file);
      if (!answer?.text) throw new Error('This program has not said its version.');
      return answer.text;
    });
    if (missing.size === 0) return { found, said: [...said.values()] };
    await Promise.all(
      [...missing].map(async (file) => {
        said.set(file, await read(file));
      }),
    );
  }
}
