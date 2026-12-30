// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The version of the CLI in a session, for the command catalog: a command the
// docs say needs a newer version than the session's is marked so.
//
// Read from what the CLIs write, never by running them: the main process does
// not have the login shell's PATH, and a running session keeps the version it
// started with even after an update.
//
//   Claude Code  every line of a transcript carries "version":"2.1.x"; the
//                last one is the version that wrote it (a session resumed by
//                a newer CLI changes version halfway). The native installer
//                links ~/.local/bin/claude to …/versions/<version>.
//   Codex        a session file starts with session_meta, whose cli_version
//                is the version that started it; $CODEX_HOME/models_cache.json
//                has the client_version of the codex that ran last.

import fs from 'fs';
import os from 'os';
import path from 'path';
import { fieldsOf } from '../common/unknown-values';
import { present } from '../common/present';

/** The parts of fs these readers use (a test hands in its own). */
interface VersionFs {
  openSync(file: string, flags: string): number;
  fstatSync(fd: number): { size: number };
  readSync(fd: number, buffer: Buffer, offset: number, length: number, position: number): number;
  closeSync(fd: number): void;
  readlinkSync(file: string): string;
  readFileSync(file: string, encoding: 'utf8'): string;
}

interface FsOptions {
  fsImpl?: VersionFs | undefined;
}
interface HomeOptions extends FsOptions {
  home?: string | undefined;
}

/** The versions of a session: what its transcript says and what is installed. */
export interface Versions {
  session?: string;
  installed?: string;
  source: 'transcript' | 'install' | 'unknown';
}

const TAIL_BYTES = 64 * 1024;
const VERSION = /"version":"(\d+\.\d+\.\d+)"/g;

/** The last `"version":"x.y.z"` in the last bytes of a file, or null. */
export function lastVersionInFile(file: string, { tailBytes = TAIL_BYTES, fsImpl = fs }: FsOptions & { tailBytes?: number } = {}): string | null {
  let fd: number | undefined;
  try {
    fd = fsImpl.openSync(file, 'r');
    const { size } = fsImpl.fstatSync(fd);
    const length = Math.min(size, tailBytes);
    const buffer = Buffer.alloc(length);
    fsImpl.readSync(fd, buffer, 0, length, size - length);
    let last: string | null = null;
    for (const m of buffer.toString('utf8').matchAll(VERSION)) last = present(m[1], 'version');
    return last;
  } catch {
    return null;
  } finally {
    if (fd !== undefined)
      try {
        fsImpl.closeSync(fd);
      } catch {
        // A file that will not close changes nothing of what was read.
      }
  }
}

/** The version the native installer's link points to (~/.local/bin/claude → …/versions/2.1.x), or null. */
export function nativeClaudeVersion({ home = os.homedir(), fsImpl = fs }: HomeOptions = {}): string | null {
  try {
    const target = fsImpl.readlinkSync(path.join(home, '.local', 'bin', 'claude'));
    const m = /(?:^|[\\/])versions[\\/](\d+\.\d+\.\d+)$/.exec(target);
    return m ? present(m[1], 'version') : null;
  } catch {
    return null;
  }
}

/** The cli_version of a Codex session file's first line (session_meta), or null. */
export function codexSessionVersion(file: string, { fsImpl = fs }: FsOptions = {}): string | null {
  let fd: number | undefined;
  try {
    fd = fsImpl.openSync(file, 'r');
    const buffer = Buffer.alloc(TAIL_BYTES);
    const read = fsImpl.readSync(fd, buffer, 0, TAIL_BYTES, 0);
    const first = buffer.toString('utf8', 0, read).split('\n')[0];
    const m = /"cli_version":"(\d+\.\d+\.\d+)"/.exec(present(first, 'first line'));
    return m ? present(m[1], 'version') : null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined)
      try {
        fsImpl.closeSync(fd);
      } catch {
        // A file that will not close changes nothing of what was read.
      }
  }
}

/** The client_version of $CODEX_HOME/models_cache.json: the codex that ran last. */
export function codexInstalledVersion({ home = os.homedir(), env = process.env, fsImpl = fs }: HomeOptions & { env?: NodeJS.ProcessEnv | undefined } = {}): string | null {
  const codexHome = env.CODEX_HOME ? path.resolve(env.CODEX_HOME) : path.join(home, '.codex');
  try {
    const v = fieldsOf(JSON.parse(fsImpl.readFileSync(path.join(codexHome, 'models_cache.json'), 'utf8'))).client_version;
    const match = typeof v === 'string' ? /^\d+\.\d+\.\d+/.exec(v) : null;
    return match ? match[0] : null;
  } catch {
    return null;
  }
}

/** Where the version the catalog compares with comes from. */
function sourceOf(session: string | null, installed: string | null): Versions['source'] {
  if (session) return 'transcript';
  return installed ? 'install' : 'unknown';
}

/**
 * `{ session?, installed?, source }` for a session of `cli`: `session` is the
 * version in its transcript, `installed` the one installed now, when they can
 * be read. `source` says where the version the catalog compares with came from.
 */
export function versionsFor({ cli, transcript, home, env, fsImpl }: HomeOptions & { cli?: string; transcript?: string | null; env?: NodeJS.ProcessEnv } = {}): Versions {
  let session: string | null = null;
  let installed: string | null = null;
  if (cli === 'claude') {
    session = transcript ? lastVersionInFile(transcript, { fsImpl }) : null;
    installed = nativeClaudeVersion({ home, fsImpl });
  } else if (cli === 'codex') {
    session = transcript ? codexSessionVersion(transcript, { fsImpl }) : null;
    installed = codexInstalledVersion({ home, env, fsImpl });
  }
  return { ...(session ? { session } : {}), ...(installed ? { installed } : {}), source: sourceOf(session, installed) };
}
