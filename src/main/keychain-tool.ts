// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// keychain-tool.ts: the key of the app's secret box (secret-box.ts, 'tool' mode), kept in an entry of the macOS login keychain
// that is made and read with Apple's own /usr/bin/security. The entries that program makes carry the partition `apple-tool:`,
// so macOS never asks again whatever build of the app reads them: a build made on this computer, signed ad hoc, has no team
// that the system could allow. Nothing here waits for the keychain with the main process: every call is asynchronous.
//
// The key never goes in an argument (`ps` shows those): `security -i` reads its commands from its standard input, and the key
// comes back on its standard output.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as path from 'node:path';

const SECURITY = '/usr/bin/security';
const KEY_BYTES = 32;
const HEX_KEY = /^[0-9a-f]{64}$/;
/** security's exit codes for an entry that is not there, and for one that already is. */
const NOT_FOUND = 44;
const ALREADY_THERE = 45;
/** A locked keychain makes the system ask for its password: the user may take a while. */
const ANSWER_MS = 120_000;

/** What a run of the tool answers: its exit code (null when it did not run or did not answer), and what it printed. */
interface Answer {
  code: number | null;
  stdout: string;
  stderr: string;
}
/** Runs the tool with arguments, and with `input` on its standard input. */
type Run = (args: string[], input: string | null) => Promise<Answer>;

interface ToolKey {
  /** The key. With `create`, a key that is not in the keychain yet is made; without it, its absence is an error. */
  get: (create: boolean) => Promise<Buffer>;
}

interface ToolKeyDeps {
  run: Run;
  random: (size: number) => Buffer;
  /** The name and the account of the entry: letters, digits, spaces and dashes only (they are written into a command). */
  entry: { service: string; account: string };
}

/** Runs a program and collects what it prints; it never rejects: a program that cannot run answers with no exit code. */
function runProgram(program: string, args: string[], input: string | null, timeoutMs: number): Promise<Answer> {
  return new Promise((resolve) => {
    const child = spawn(program, args, { stdio: ['pipe', 'pipe', 'pipe'], timeout: timeoutMs });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.stdin.on('error', () => {});
    child.on('error', (error) => resolve({ code: null, stdout, stderr: error.message }));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(input ?? '');
  });
}

/** The real tool. */
const runSecurity: Run = (args, input) => runProgram(SECURITY, args, input, ANSWER_MS);

/**
 * The entry of the key of one data folder. The installed app's entry has the account `default`; any other data folder
 * (the development app, a test package, AXIBOARD_DATA_DIR) gets an account of its own, named after its path, so that none
 * of them reads or replaces the installed app's key. A variable that names the default folder itself is the installed app's.
 */
function keychainEntry(service: string, dataDir: string | undefined, defaultDir?: string): { service: string; account: string } {
  if (!dataDir || (defaultDir !== undefined && path.resolve(dataDir) === path.resolve(defaultDir))) return { service, account: 'default' };
  return { service, account: `data-${createHash('sha256').update(path.resolve(dataDir)).digest('hex').slice(0, 16)}` };
}

const why = (answer: Answer): string => answer.stderr.trim() || `exit code ${answer.code ?? 'none'}`;

/** The key of an entry, made when it is not there and the caller allows it. One question at a time. */
function createToolKey({ run, random, entry }: ToolKeyDeps): ToolKey {
  let kept: Buffer | null = null;
  let turn: Promise<unknown> = Promise.resolve();

  async function find(): Promise<Buffer | null> {
    const found = await run(['find-generic-password', '-s', entry.service, '-a', entry.account, '-w'], null);
    if (found.code === NOT_FOUND) return null;
    if (found.code !== 0) throw new Error(`The keychain did not give this app's key (${why(found)}).`);
    const hex = found.stdout.trim();
    if (!HEX_KEY.test(hex)) throw new Error("The entry of this app's key in the keychain does not hold a key: it was changed by another program.");
    return Buffer.from(hex, 'hex');
  }

  /** Writes a key into the entry. Another run may have made it first: its key is the one (never replace an entry). */
  async function store(key: Buffer): Promise<Buffer> {
    const command = `add-generic-password -s "${entry.service}" -a "${entry.account}" -w ${key.toString('hex')}\n`;
    const added = await run(['-i'], command);
    if (added.code === 0) return key;
    // What another run sealed with its key would be lost with a replaced entry.
    const other = added.code === ALREADY_THERE ? await find() : null;
    if (other === null) throw new Error(`The keychain did not keep this app's key (${why(added)}).`);
    return other;
  }

  async function load(create: boolean): Promise<Buffer> {
    if (kept !== null) {
      // A secret sealed now must be readable after a restart: the entry may have been deleted since the key was read.
      if (create) kept = (await find()) ?? (await store(kept));
      return kept;
    }
    const found = await find();
    if (found === null && !create) throw new Error("This app's key is not in the keychain any more, so what was sealed with it cannot be read.");
    kept = found ?? (await store(random(KEY_BYTES)));
    return kept;
  }

  return {
    get: (create) => {
      const answer = turn.then(() => load(create));
      turn = answer.catch(() => {});
      return answer;
    },
  };
}

export { createToolKey, keychainEntry, runProgram, runSecurity };
export type { Answer, Run, ToolKey };
