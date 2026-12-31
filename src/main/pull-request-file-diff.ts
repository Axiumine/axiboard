// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pull-request-file-diff.js — the diff of one file of a pull request, or of
// one of its commits, when GitHub gives none.
//
// GitHub leaves out the patch of a file git takes for binary (a NUL byte near
// its start), and it does not follow a `.gitattributes` that gives the file a
// text diff: a prompt template that uses NULs as delimiters is text all the
// same. When the view opens such a file, its two versions come from GitHub
// (the contents API, which gives a file's bytes up to 1 MB) and, when both are
// UTF-8 text, git compares them: `git diff --no-index --text` on two temporary
// files, never in the repository. The patch comes back in GitHub's shape, the
// hunks only, with each NUL shown as ␀.
//
// The two versions: for a pull request, the merge base of its base and its
// head, what GitHub compares; for a commit, its first parent and itself.
// Everything goes through pull-requests.js (the same gh, remote and error
// words), and only validated numbers, hashes and paths reach gh.

import fs from 'fs';
import os from 'os';
import path from 'path';
import * as pr from './pull-requests';
import * as git from './git';
import { BINARY_EXTENSIONS } from './project-files';
import { fieldOf, fieldsIn, fieldsOf, messageOf } from '../common/unknown-values';

/** An error result: `error` in words the view shows, `code` for the caller. */
type Failure = pr.ErrorResult;

/** What gh needs to name the repository of a pull request. */
type Target = pr.ParsedRemote;

/** One `gh api` answer: the JSON, or why there is none. */
type JsonAnswer = { json: unknown; failure?: undefined } | { failure: Failure; json?: undefined };

/** The two commits to compare. */
type Versions = { from: string | null; to: string; failure?: undefined } | { failure: Failure; from?: undefined; to?: undefined };

/** One version of a file. */
interface Version {
  bytes?: Buffer;
  tooLarge?: boolean;
  notFile?: boolean;
  failure?: Failure;
}

export const MAX_TEXT_BYTES = 1024 * 1024; // the contents API gives a file's bytes up to 1 MB
const MAX_PATH = 4096;
const STATUSES = ['added', 'deleted', 'modified', 'renamed'];
const NUL_SHOWN = '\u2400'; // ␀

const asText = (value: unknown): string => String(value);

function validSha(value: unknown): string | null {
  return typeof value === 'string' && /^[0-9a-f]{40}$/.test(value) ? value : null;
}

/** A path as GitHub lists it: relative, no empty, `.` or `..` part, no NUL. */
export function validPath(value: unknown): string | null {
  if (typeof value !== 'string' || !value || value.length > MAX_PATH || value.includes('\0')) return null;
  const parts = value.split('/');
  return parts.every((part) => part && part !== '.' && part !== '..') ? value : null;
}

/** The contents API's path for a file at a commit, each part of its path encoded. */
export function contentsPath(target: Target, filePath: string, ref: string): string {
  const encoded = filePath.split('/').map(encodeURIComponent).join('/');
  return `repos/${target.owner}/${target.repo}/contents/${encoded}?ref=${ref}`;
}

/** Run `gh api` for one JSON answer: { json } or { failure }. */
async function ghJson(target: Target, endpoint: string, jq: string): Promise<JsonAnswer> {
  let result: pr.GhResult;
  try {
    result = await pr.run(['api', '--hostname', target.host, endpoint, '--jq', jq], { timeoutMs: pr.READ_TIMEOUT_MS });
  } catch (err) {
    return { failure: pr.thrownFailure(err) };
  }
  if (result.code !== 0) return { failure: pr.ghFailure(result, target) };
  try {
    const json: unknown = JSON.parse(result.stdout);
    return { json };
  } catch {
    return { failure: { error: 'gh answered with something that is not GitHub data', code: 'gh-failed' } };
  }
}

/**
 * The commits to compare, { from, to }: `from` null for a commit with no
 * parent. A pull request's merge base comes from its comparison's second
 * page, which leaves out the commits and the files.
 */
async function versionsOf(target: Target, { number, sha }: { number: number | null; sha: string | null }): Promise<Versions> {
  const repo = `repos/${target.owner}/${target.repo}`;
  if (sha) {
    const commit = await ghJson(target, `${repo}/git/commits/${sha}`, '{parent: .parents[0].sha}');
    if (commit.failure) return commit;
    return { from: validSha(fieldOf(commit.json, 'parent')), to: sha };
  }
  const pull = await ghJson(target, `${repo}/pulls/${number}`, '{base: .base.sha, head: .head.sha}');
  if (pull.failure) return pull;
  const base = validSha(fieldOf(pull.json, 'base'));
  const head = validSha(fieldOf(pull.json, 'head'));
  if (!base || !head) return { failure: { error: 'GitHub did not say which commits the pull request compares', code: 'gh-failed' } };
  const compare = await ghJson(target, `${repo}/compare/${base}...${head}?per_page=1&page=2`, '{base: .merge_base_commit.sha}');
  if (compare.failure) return compare;
  const mergeBase = validSha(fieldOf(compare.json, 'base'));
  if (!mergeBase) return { failure: { error: "GitHub did not give the pull request's merge base", code: 'gh-failed' } };
  return { from: mergeBase, to: head };
}

/** One version of a file: { bytes }, { tooLarge }, { notFile } (a submodule, a link) or { failure }. */
async function versionAt(target: Target, filePath: string, ref: string): Promise<Version> {
  const answer = await ghJson(target, contentsPath(target, filePath, ref), '{type, encoding, size, content}');
  if (answer.failure) return answer;
  const { type, encoding, size, content } = fieldsIn(answer.json);
  if (type !== 'file') return { notFile: true };
  const length = Number(size);
  // A size that is no number is one that nothing says is small enough.
  if (Number.isNaN(length) || length > MAX_TEXT_BYTES || encoding !== 'base64' || typeof content !== 'string') return { tooLarge: true };
  return { bytes: Buffer.from(content, 'base64') };
}

/** True for bytes that read as UTF-8 text: valid UTF-8, NULs at most a tenth of them (UTF-16 is half NULs). */
export function isText(bytes: Uint8Array): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return false;
  }
  let nuls = 0;
  for (const byte of bytes) if (byte === 0) nuls++;
  return nuls * 10 <= bytes.length;
}

/** git's diff output in GitHub's shape: from the first hunk on, without the last newline, NULs shown as ␀. */
export function hunksOf(output: unknown): string {
  const text = asText(output || '');
  const first = /^@@/m.exec(text);
  if (!first) return '';
  return text.slice(first.index).replace(/\n$/, '').split('\0').join(NUL_SHOWN);
}

/** The hunks between two versions' bytes, git comparing them as text. */
export async function diffBytes(before: Buffer, after: Buffer): Promise<string> {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'axiboard-pr-diff-'));
  try {
    const a = path.join(dir, 'a');
    const b = path.join(dir, 'b');
    await Promise.all([fs.promises.writeFile(a, before), fs.promises.writeFile(b, after)]);
    const output = await git.runRaw(['diff', '--no-index', '--text', '--no-color', '--no-ext-diff', '--no-textconv', '--unified=3', '--', 'a', 'b'], dir, { allowExitCodes: [1] });
    return hunksOf(output);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** The pull request or the commit a diff is of: one of the two, else null. */
function sourceOf(number: unknown, sha: unknown): { number: number | null; sha: string | null } | null {
  const n = number == null ? null : pr.validNumber(number);
  const commit = sha == null ? null : validSha(sha);
  return Boolean(n) !== Boolean(commit) ? { number: n, sha: commit } : null;
}

/** The file's path and the one it had before, or null when either is not a path of a repository. */
function pathsOf(filePath: unknown, oldPath: unknown): { file: string; previous: string } | null {
  const file = validPath(filePath);
  const previous = oldPath == null ? null : validPath(oldPath);
  if (!file || (oldPath != null && !previous)) return null;
  return { file, previous: previous || file };
}

/** The two versions of a file, empty on the side where it was not there. */
function bothVersions(target: Target, { file, previous }: { file: string; previous: string }, { from, to }: { from: string | null; to: string }, status: string): Promise<[Version, Version]> {
  const empty: Version = { bytes: Buffer.alloc(0) };
  return Promise.all([status === 'added' || !from ? empty : versionAt(target, previous, from), status === 'deleted' ? empty : versionAt(target, file, to)]);
}

/** The patch git makes of two texts, or why it could not. */
async function patchOf(before: Buffer, after: Buffer): Promise<Failure | { ok: true; patch: string }> {
  try {
    return { ok: true, patch: await diffBytes(before, after) };
  } catch (err) {
    return { error: fieldsOf(err).message ? messageOf(err) : String(err), code: 'git-failed' };
  }
}

/** What the view gets of the two versions: the patch, or why there is none. */
async function compared(before: Version, after: Version): Promise<Failure | { ok: true; binary?: true; tooLarge?: true; patch?: string }> {
  if (before.failure) return before.failure;
  if (after.failure) return after.failure;
  if (before.tooLarge || after.tooLarge) return { ok: true, tooLarge: true };
  if (!before.bytes || !after.bytes || !isText(before.bytes) || !isText(after.bytes)) return { ok: true, binary: true };
  return patchOf(before.bytes, after.bytes);
}

/**
 * The diff of one file GitHub gave no patch for: { ok, patch } (empty when
 * its text did not change), { ok, binary } or { ok, tooLarge }, or { error }.
 * `number` names a pull request, `sha` one of its commits.
 */
export async function textDiff(
  dir: string,
  {
    remote = null,
    number,
    sha,
    path: filePath,
    oldPath,
    status = 'modified',
  }: {
    remote?: string | null;
    number?: unknown;
    sha?: unknown;
    path?: unknown;
    oldPath?: unknown;
    status?: string;
  } = {},
): Promise<Failure | { ok: true; binary?: true; tooLarge?: true; patch?: string }> {
  const source = sourceOf(number, sha);
  const paths = pathsOf(filePath, oldPath);
  if (!source || !paths || !STATUSES.includes(status)) return { error: 'Not a file of a pull request or commit', code: 'bad-request' };
  if (BINARY_EXTENSIONS.has(path.extname(paths.file).toLowerCase())) return { ok: true, binary: true };
  const { target, failure } = await pr.targetFor(dir, remote);
  if (failure) return failure;
  const versions = await versionsOf(target, source);
  if (versions.failure) return versions.failure;
  const [before, after] = await bothVersions(target, paths, versions, status);
  return compared(before, after);
}
