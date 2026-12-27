// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Finding codebase-memory-mcp (CBM) again and again without stopping the app.
//
// cbm-client.ts asks for the binary every few seconds. cbm-locator.ts answers
// by running `<binary> --version` (up to 10 s) and by reading and parsing
// Claude Code's config, megabytes of it, both on the main thread. Here each of
// the two answers is kept while the file it came from is the same (its path,
// size and time of change). When that file has changed, the old answer is
// given at once and the new one is read in the background, one at a time.
// The first look, and one that must be fresh (a start, a download, Restart),
// reads what changed on the spot, as the locator always did. A program that
// did not run is not an answer to keep: it can be a time-out, or a disk that
// was busy for a moment, and CBM would be "not installed" until the app quits.
// A fresh look runs it again, and a look from what was kept asks again in the
// background after a short while.

import childProcess from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { promisify } from 'node:util';

// A program that did not run is run again, by a look from what was kept, after this long.
const FAILED_RETRY_MS = 30_000;
/** How long a failure is an answer even for a fresh look: the calls that follow at once would each stop the app for the whole time-out. */
const FAILED_REST_MS = 2000;

interface Found {
  path: string;
  source: string;
  version: string;
  ok: boolean;
}
interface Registered {
  name: string | undefined;
  command: string;
  args: string[];
}
type ExecSync = (file: string, args: string[], options: childProcess.ExecFileSyncOptions) => string | Buffer;
type ExecAsync = (file: string, args: string[], options: childProcess.ExecFileOptions) => Promise<{ stdout: string | Buffer }>;
type ReadSync = (file: string, encoding: 'utf8') => string;
type ReadAsync = (file: string, encoding: 'utf8') => Promise<string>;
/** What `--version` printed, or null when the program did not run. */
type Output = string | Buffer | null;

/** What this module uses of cbm-locator.ts. */
interface Locator {
  locateCbm: (options: { configured: string | null; home: string; env: NodeJS.ProcessEnv; exec: ExecSync; registered: () => Registered | null }) => Found | null;
  registeredServer: (options: { configPath: string; readFile: ReadSync }) => Registered | null;
  claudeConfigPath: (options: { env: NodeJS.ProcessEnv; home: string }) => string;
}

interface Deps {
  /** The path of the binary chosen in the app's settings, or null. */
  configured: () => string | null | undefined;
  locator: Locator;
  home: string;
  env: NodeJS.ProcessEnv;
  stat: (file: string) => { size: number; mtimeMs: number };
  execSync: ExecSync;
  execAsync: ExecAsync;
  readSync: ReadSync;
  readAsync: ReadAsync;
  now: () => number;
}

/** `at` is when it was read; `asked` is the signature a new read was asked for. */
interface Version {
  sig: string;
  output: Output;
  at: number;
  asked?: string;
}
interface Agents {
  sig: string;
  server: Registered | null;
  asked?: string;
}

/** The answers kept, what is to be read again and the one job that reads it. */
class Kept {
  readonly #deps: Deps;
  readonly #versions = new Map<string, Version>();
  #agents: Agents | null = null;
  readonly #staleBinaries = new Set<string>();
  #staleConfig = false;
  #working: Promise<void> | null = null;

  constructor(deps: Deps) {
    this.#deps = deps;
  }

  /** A file's identity for as long as nothing writes to it; empty when it cannot be read. */
  #signature(file: string): string {
    try {
      const { size, mtimeMs } = this.#deps.stat(file);
      return `${size}:${mtimeMs}`;
    } catch {
      return '';
    }
  }

  #later(): void {
    if (this.#working) return;
    this.#working = this.#readAgain().finally(() => {
      this.#working = null;
    });
  }

  async #readAgain(): Promise<void> {
    const { execAsync, readAsync, locator, env, home } = this.#deps;
    while (this.#staleBinaries.size || this.#staleConfig) {
      for (const bin of this.#staleBinaries) {
        this.#staleBinaries.delete(bin);
        const sig = this.#signature(bin);
        const output = await execAsync(bin, ['--version'], { encoding: 'utf8', timeout: 10_000 }).then(
          ({ stdout }) => stdout,
          () => null,
        );
        this.#versions.set(bin, { sig, output, at: this.#deps.now() });
      }
      if (this.#staleConfig) {
        this.#staleConfig = false;
        const file = locator.claudeConfigPath({ env, home });
        const sig = this.#signature(file);
        const text = await readAsync(file, 'utf8').catch(() => '');
        this.#agents = { sig, server: locator.registeredServer({ configPath: file, readFile: () => text }) };
      }
    }
  }

  /** Whether what was kept of a binary is to be read again: the file changed, or the program did not run and a while has passed. */
  #due(kept: Version, sig: string): boolean {
    if (kept.asked === sig) return false;
    return kept.sig !== sig || (kept.output === null && this.#deps.now() - kept.at >= FAILED_RETRY_MS);
  }

  /** `<binary> --version` as locateCbm runs it: kept while the binary is the same and ran, else read at once (fresh) or soon. */
  version(fresh: boolean, bin: string, args: string[], options: childProcess.ExecFileSyncOptions): string | Buffer {
    const sig = this.#signature(bin);
    const kept = this.#versions.get(bin);
    const again = kept && (kept.sig !== sig || (kept.output === null && this.#deps.now() - kept.at >= FAILED_REST_MS));
    if (kept && !(fresh && again)) {
      if (this.#due(kept, sig)) {
        kept.asked = sig;
        this.#staleBinaries.add(bin);
        this.#later();
      }
      return this.#output(bin, kept.output);
    }
    let output: Output = null;
    try {
      output = this.#deps.execSync(bin, args, options);
    } catch {
      /* kept as a program that did not run, until it is asked again */
    }
    this.#versions.set(bin, { sig, output, at: this.#deps.now() });
    return this.#output(bin, output);
  }

  /** What readVersion of the locator takes for a program that did not run is a throw. */
  #output(bin: string, output: Output): string | Buffer {
    if (output === null) throw new Error(`${bin} did not run`);
    return output;
  }

  /** The CBM server the agents have registered, kept the same way. */
  registered(fresh: boolean): Registered | null {
    const { locator, env, home, readSync } = this.#deps;
    const file = locator.claudeConfigPath({ env, home });
    const sig = this.#signature(file);
    const kept = this.#agents;
    if (kept && (kept.sig === sig || !fresh)) {
      if (kept.sig !== sig && kept.asked !== sig) {
        kept.asked = sig;
        this.#staleConfig = true;
        this.#later();
      }
      return kept.server;
    }
    this.#agents = { sig, server: locator.registeredServer({ configPath: file, readFile: readSync }) };
    return this.#agents.server;
  }
}

/** `locator.locateCbm`, answered from what was kept while the files are the same. `options` replace the defaults (tests). */
export function createCbmLocate(options: Partial<Deps> & { locator: Locator }): (options?: { fresh?: boolean }) => Found | null {
  const deps: Deps = {
    configured: () => null,
    home: os.homedir(),
    env: process.env,
    stat: fs.statSync,
    execSync: childProcess.execFileSync,
    execAsync: promisify(childProcess.execFile),
    readSync: fs.readFileSync,
    readAsync: fs.promises.readFile,
    now: Date.now,
    ...options,
  };
  const kept = new Kept(deps);
  const { locator, home, env } = deps;
  return ({ fresh = false } = {}) =>
    locator.locateCbm({
      configured: deps.configured() ?? null,
      home,
      env,
      exec: (bin, args, execOptions) => kept.version(fresh, bin, args, execOptions),
      registered: () => kept.registered(fresh),
    });
}
