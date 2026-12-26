// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commits of a checkout: the last one, the ones no remote has, and the lines of `git log` read.

import { run } from './git-exec';
import { runOr, trimNewlines } from './git-common';
import { parseShortStat } from './git-parse';
import type { ShortStat } from './git-parse';

/** The fields of a record of `git log`, which writes every one its format names. */
type Fields = [string, string, string, string, string];

/**
 * { hash, time (ms), subject } of the commit checked out in dir, or null.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export async function lastCommit(dir: string): Promise<{ hash: string; time: number; subject: string } | null> {
  try {
    const out = await run(['log', '-1', '--format=%H%x00%ct%x00%s'], dir);
    if (!out) return null;
    const [hash, seconds, subject] = out.split('\0') as [string, string, string];
    return { hash, time: Number(seconds) * 1000, subject: subject || '' };
  } catch {
    return null;
  }
}

const UNPUSHED_LIST_LIMIT = 200;

/** One commit of `git log --format=%x1e%H%x00%h%x00%an%x00%at%x00%s --shortstat`. */
interface LogCommit extends ShortStat { hash: string; shortHash: string; author: string; time: number; subject: string; files: number }

function logCommit(chunk: string): LogCommit {
  const newline = chunk.indexOf('\n');
  const head = newline === -1 ? chunk : chunk.slice(0, newline);
  const rest = newline === -1 ? '' : chunk.slice(newline + 1);
  const [hash, shortHash, author, seconds, subject] = head.split('\0') as Fields;
  const files = Number(/^ (\d+) files? changed/m.exec(rest)?.[1] || 0);
  return { hash, shortHash, author, time: Number(seconds) * 1000, subject: subject || '', files, ...parseShortStat(rest) };
}

export function parseLogWithStat(output: unknown): LogCommit[] {
  const given: unknown = output || '';
  return String(given).split('\x1e').filter(chunk => chunk.trim()).map(logCommit);
}

/**
 * The commits checked out in dir that no remote has, for deciding whether a
 * worktree can go: { kind, base, total, commits, truncated }.
 *
 * kind 'upstream': the branch has an upstream; the commits it is ahead by.
 * kind 'remotes': no upstream (a new branch, a detached head); the commits on
 * no remote-tracking branch. kind 'local': the repository has no remote at
 * all; the commits not in `fallbackBase` (the main worktree's branch), when
 * given. kind 'none': nothing to compare with.
 */
type UnpushedKind = 'upstream' | 'remotes' | 'local' | 'none';
interface UnpushedCommits { kind: UnpushedKind; base: string; total: number; commits: LogCommit[]; truncated: boolean }

interface Range { kind: UnpushedKind; base: string; range: string[] }

/** The commits that count as not pushed, or null when there is nothing to compare with. */
function unpushedRange(upstream: string, remotes: string[], fallbackBase: string): Range | null {
  if (upstream) return { kind: 'upstream', base: upstream, range: ['@{upstream}..HEAD'] };
  if (remotes.length) return { kind: 'remotes', base: '', range: ['HEAD', '--not', '--remotes'] };
  if (!fallbackBase || fallbackBase.startsWith('-')) return null;
  return { kind: 'local', base: fallbackBase, range: ['HEAD', '--not', `refs/heads/${fallbackBase}`] };
}

async function upstreamOf(dir: string): Promise<string> {
  try { return await run(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'], dir); } catch { return ''; }
}

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export async function unpushedCommits(dir: string, { fallbackBase = '', limit = UNPUSHED_LIST_LIMIT }: { fallbackBase?: string; limit?: number } = {}): Promise<UnpushedCommits> {
  const empty: UnpushedCommits = { kind: 'none', base: '', total: 0, commits: [], truncated: false };
  // A repository without a commit yet has nothing to push.
  try { await run(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], dir); } catch { return empty; }
  const upstream = await upstreamOf(dir);
  const remotes = (await runOr(['remote'], dir, '')).split('\n').map(name => name.trim()).filter(Boolean);
  const unpushed = unpushedRange(upstream, remotes, fallbackBase);
  if (!unpushed) return empty;
  const { kind, base, range } = unpushed;
  const wanted: unknown = limit;
  const max = Math.max(1, Math.min(UNPUSHED_LIST_LIMIT, Number(wanted) || UNPUSHED_LIST_LIMIT));
  const [count, log] = await Promise.all([
    runOr(['rev-list', '--count', ...range, '--'], dir, '0'),
    runOr(['log', `-${max}`, '--no-color', '--format=%x1e%H%x00%h%x00%an%x00%at%x00%s', '--shortstat', ...range, '--'], dir, ''),
  ]);
  const commits = parseLogWithStat(log);
  const total = Math.max(Number(count.trim()) || 0, commits.length);
  return { kind, base, total, commits, truncated: total > commits.length };
}

export interface Commit { hash: string; shortHash: string; author: string; date: string; subject: string }

export function parseCommits(output: unknown): Commit[] {
  const given: unknown = output || '';
  return String(given)
    .split('\x1e')
    .map(trimNewlines)
    .filter(Boolean)
    .map((record) => {
      const [hash, shortHash, author, date, subject] = record.split('\0') as Fields;
      return { hash, shortHash, author, date, subject };
    });
}
