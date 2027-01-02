// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Resolving the conflicts of a pull request (GitLab: merge request) with the user's choices: the target branch is merged
// into the request's branch in memory, each conflicting file is written as chosen, and the merge commit is pushed to the
// request's branch, never with force. The working tree, the index and the local branches are left as they are: the
// files are put together in an index of their own, in a temporary folder. git runs no commit hook for such a commit
// (commit-tree); the push runs the pre-push hook as any push does.

import fs from 'fs';
import os from 'os';
import path from 'path';

import { run, runHooked, runRaw } from './git-exec';
import { asItEnded, resolveText, sidesAtEnd } from './pull-conflict-parse';
import { pushTarget, type PushTarget } from './pull-conflict-push';
import { byHand, failureOf, mergeOf, requestOf, sidesOf, MAX_FILE_BYTES, MAX_FILES, type Merge } from './pull-request-conflicts';
import { present } from '../common/present';
import type { BlockChoice, FileChoice, ResolveAnswer } from '../common/pull-conflicts';
import { fieldsIn, isList } from '../common/unknown-values';

const MOVED = { error: 'The branches moved since the conflicts were read. Read them again.', code: 'moved' };
// What git says of a push that is not on top of the branch (not of one a hook or the server refuses).
const BEHIND = /\[rejected]|non-fast-forward|fetch first/;

const isSide = (value: unknown): value is 'ours' | 'theirs' => value === 'ours' || value === 'theirs';

function isBlockChoice(value: unknown): value is BlockChoice {
  if (isSide(value) || value === 'both') return true;
  const { text } = fieldsIn(value);
  return typeof text === 'string' && text.length <= MAX_FILE_BYTES;
}

function choiceOf(value: unknown): FileChoice | null {
  const { path: file, side, blocks } = fieldsIn(value);
  if (typeof file !== 'string' || !file) return null;
  if (isSide(side)) return { path: file, side };
  return isList(blocks) && blocks.every(isBlockChoice) ? { path: file, blocks } : null;
}

/** The choices by path, or null when what was sent is not a list of choices. */
function choicesOf(value: unknown): Map<string, FileChoice> | null {
  if (!isList(value) || value.length > MAX_FILES) return null;
  const choices = new Map<string, FileChoice>();
  for (const item of value) {
    const choice = choiceOf(item);
    if (!choice) return null;
    choices.set(choice.path, choice);
  }
  return choices;
}

/** The mode of a file of a tree. */
async function modeOf(dir: string, tree: string, file: string): Promise<string> {
  // `mode type sha\tpath`.
  const entry = await run(['--literal-pathspecs', 'ls-tree', '-z', tree, '--', file], dir);
  return entry.split(' ', 1).join('');
}

/** A side's own file, a byte a character. */
const sideText = (dir: string, sha: string): Promise<string> => runRaw(['cat-file', 'blob', sha], dir, { encoding: 'latin1', maxBuffer: 64 * MAX_FILE_BYTES });

/** The conflicts of a merged file resolved by their choices, ending as the side that was taken ends. */
async function resolvedText(dir: string, merge: Merge, file: string, choices: readonly BlockChoice[]): Promise<string> {
  const { commits, merged } = merge;
  const text = await runRaw(['cat-file', 'blob', `${merged.tree}:${file}`], dir, { encoding: 'latin1' });
  const resolved = resolveText(text, commits.base, commits.head, choices);
  if (resolved === null) throw new Error(`The choices do not match the conflicts of ${file}.`);
  const sides = sidesAtEnd(text, commits.base, commits.head, choices);
  // A file with conflicts inside it is there on both sides.
  const stages = sidesOf(merge, file);
  return asItEnded(resolved, await Promise.all(sides.map((side) => sideText(dir, present(stages[side], file).sha))));
}

/** The line of `update-index --index-info` that writes the chosen file, or takes it away. */
async function recordOf(dir: string, merge: Merge, choice: FileChoice): Promise<string> {
  const { commits, merged } = merge;
  const file = choice.path;
  if (!byHand(merge, file)) throw new Error(`${file} cannot be resolved here: use an agent.`);
  if ('side' in choice) {
    const entry = sidesOf(merge, file)[choice.side];
    return entry ? `${entry.mode} ${entry.sha}\t${file}` : `0 ${'0'.repeat(commits.head.length)}\t${file}`;
  }
  const resolved = await resolvedText(dir, merge, file, choice.blocks);
  const sha = await run(['hash-object', '-w', '--stdin'], dir, { input: Buffer.from(resolved, 'latin1') });
  return `${await modeOf(dir, merged.tree, file)} ${sha}\t${file}`;
}

/** The tree of the merge with the given entries in it, put together in an index of its own. */
async function treeWith(dir: string, tree: string, records: string[]): Promise<string> {
  const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'axiboard-resolve-'));
  const env = { GIT_INDEX_FILE: path.join(folder, 'index') };
  try {
    await run(['read-tree', tree], dir, { env });
    await run(['update-index', '-z', '--index-info'], dir, { env, input: records.map((record) => `${record}\0`).join('') });
    return await run(['write-tree'], dir, { env });
  } finally {
    await fs.promises.rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

async function resolvedTree(dir: string, merge: Merge, choices: Map<string, FileChoice>): Promise<string> {
  const records: string[] = [];
  for (const file of merge.merged.paths) {
    const choice = choices.get(file);
    if (!choice) throw new Error(`There is no choice for ${file}.`);
    records.push(await recordOf(dir, merge, choice));
  }
  return treeWith(dir, merge.merged.tree, records);
}

/** The merge commit, the request's branch first: signed when the user signs their commits. */
async function commitOf(dir: string, { commits, branch }: Merge, tree: string, into: string): Promise<string> {
  const signs = await run(['config', '--type=bool', '--get', 'commit.gpgsign'], dir).catch(() => '');
  const sign = signs === 'true' ? ['-S'] : [];
  return run(['commit-tree', ...sign, tree, '-p', commits.head, '-p', commits.base, '-m', `Merge branch '${branch}' into ${into}`], dir);
}

/**
 * Push the commit to the request's branch. Someone may have pushed to it since it was read, and GitHub moves the ref the
 * request is read from a little later: git then refuses the push.
 */
async function pushed(dir: string, { source, branch }: Exclude<PushTarget, { failure: unknown }>, commit: string): Promise<ResolveAnswer> {
  try {
    await runHooked(['push', '--', source, `${commit}:refs/heads/${branch}`], dir);
  } catch (err) {
    // Git's own words are on stderr: what a hook writes to stdout is not read for them.
    if (BEHIND.test(String(fieldsIn(err).stderr))) return MOVED;
    throw err;
  }
  return { ok: true, branch, commit };
}

async function apply(dir: string, options: unknown, choices: Map<string, FileChoice>): Promise<ResolveAnswer> {
  const seen = fieldsIn(fieldsIn(options).commits);
  const found = await requestOf(dir, options);
  if ('failure' in found) return found.failure;
  const merge = await mergeOf(dir, found.request);
  if (merge.commits.base !== seen.base || merge.commits.head !== seen.head) return MOVED;
  const target = await pushTarget(dir, found.request);
  if ('failure' in target) return target.failure;
  return pushed(dir, target, await commitOf(dir, merge, await resolvedTree(dir, merge, choices), target.branch));
}

/** What the page sends: { forge, remote, number, base, commits, files }. */
export async function resolveConflicts(dir: string, options: unknown): Promise<ResolveAnswer> {
  const choices = choicesOf(fieldsIn(options).files);
  if (!choices) return { error: 'Not a resolution of the conflicts', code: 'bad-request' };
  try {
    return await apply(dir, options, choices);
  } catch (err) {
    return failureOf(err);
  }
}
