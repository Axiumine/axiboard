// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// gh-call.ts: what every question the factory asks of GitHub through gh is made of: the repository as gh takes it, one run of gh
// with its failures as errors, and its JSON read without trusting its shape. github.ts and github-checks.ts are built on it.
import { fieldsOf, isList } from '../../common/unknown-values';
import { str } from '../gql-read';
import { askAgain } from './net-retry';
import type { Sleep } from './net-retry';

/** What a gh run gives back whatever the exit code. */
interface GhOutput {
  stdout: string;
  stderr: string;
  code: number | null;
}

/** The gh runner of pull-requests.ts. */
type RunGh = (args: string[], opts?: { input?: string | null; timeoutMs?: number; env?: Record<string, string> }) => Promise<GhOutput>;

interface Target {
  /** The repository as gh takes it after -R. */
  repo: string;
  /** The owner of the repository. */
  owner: string;
  /** `repos/owner/name`, the start of every gh api path. */
  apiBase: string;
  /** `--hostname host` for gh api, or nothing for github.com. */
  hostArgs: string[];
}

const READ_MS = 30_000;
const WRITE_MS = 120_000;
const NAME = /^[A-Za-z0-9._-]+$/;

function target(repo: string): Target {
  const parts = repo.split('/');
  if (parts.length < 2 || parts.length > 3 || !parts.every((p) => NAME.test(p) && p !== '.' && p !== '..')) throw new Error(`Not a repository: "${repo}" (use owner/repo or host/owner/repo).`);
  const host = parts.length === 3 ? parts[0] : undefined;
  return { repo, owner: String(parts.at(-2)), apiBase: `repos/${parts.slice(-2).join('/')}`, hostArgs: host === undefined ? [] : ['--hostname', host] };
}

function number(n: number): string {
  if (!Number.isInteger(n) || n < 1) throw new Error(`Not an issue or pull request number: ${String(n)}.`);
  return String(n);
}

function failure(args: string[], out: GhOutput): Error {
  const detail = (out.stderr || out.stdout || '').trim() || `exit code ${String(out.code)}`;
  return new Error(`gh ${args.slice(0, 2).join(' ')} failed: ${detail}`);
}

function notFound(out: GhOutput): boolean {
  return /\b404\b/.test(out.stderr);
}

async function exec(run: RunGh, args: string[], opts: { input?: string; timeoutMs?: number } = {}): Promise<GhOutput> {
  return run(args, { timeoutMs: READ_MS, ...opts });
}

/** Runs gh and gives its stdout; throws when gh fails. */
async function ok(run: RunGh, args: string[], opts: { input?: string; timeoutMs?: number } = {}): Promise<string> {
  const out = await exec(run, args, opts);
  if (out.code !== 0) throw failure(args, out);
  return out.stdout;
}

function parse(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`gh gave no valid JSON for ${what}.`);
  }
}

/** The fields of something that has to be in gh's answer: null or nothing there is an error, not an empty one. */
function fields(value: unknown): Record<string, unknown> {
  if (value === null || value === undefined) throw new TypeError('gh left out a part of its answer.');
  return fieldsOf(value);
}

/** Something that has to be a list in gh's answer. */
function list(value: unknown): unknown[] {
  if (!isList(value)) throw new TypeError('gh gave no list where one was asked for.');
  return value;
}

function login(user: unknown): string {
  return str(fieldsOf(user).login);
}

/** `run` for the questions: one that fails because of the network is asked again (net-retry.ts). */
function reader(run: RunGh, sleep?: Sleep): RunGh {
  return (args, opts) =>
    askAgain(
      () => run(args, opts),
      (out) => (out.code === 0 ? null : out.stderr),
      sleep,
    );
}

export { READ_MS, WRITE_MS, exec, failure, fields, list, login, notFound, number, ok, parse, reader, target };
export type { GhOutput, RunGh, Target };
