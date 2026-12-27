// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Sending a commit to the queue: it has to be clean, not landed, and to merge with the target unless it waits for an
// entry that has not landed. What it waits for has to be in the queue, and where commits are picked one by one it may
// hold no merge that picking would lose. Its ref keeps it alive until it lands or is given up.

import { QueueError } from '../engine';
import type { Submission, SubmitRequest } from '../engine';
import { commitOf, requireClean } from '../worktree-git';
import { findConfig, parseConfig } from './config';
import type { NativeConfig } from './config';
import { close, closeAndTell, descendants, isFailure } from './plan';
import { changedFiles, drop, entryRef, fetchTarget, keep, originRef, say } from './repo';
import type { Repo } from './repo';
import { readState, updateState } from './store';
import type { Emit, State, StoredEntry } from './store';

/** The head of a worktree, as it is sent. */
interface Head {
  commit: string;
  branch: string;
  title: string | null;
}

async function headOf({ git }: Repo, folder: string): Promise<Head> {
  await requireClean(git, folder);
  const commit = await commitOf(git, folder, 'HEAD');
  const branch = (await git(['symbolic-ref', '--quiet', '--short', 'HEAD'], folder)).stdout.trim();
  const title = (await say(git, folder, ['log', '-1', '--format=%s', commit])).trim();
  return { commit, branch: branch || 'HEAD', title: title || null };
}

/** A name of the queue out of the branch: its id is this and the start of the commit. */
function slugOf({ branch, commit }: Head): string {
  const raw = branch === 'HEAD' ? `commit-${commit.slice(0, 8)}` : branch;
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '');
  return slug.slice(0, 40) || 'item';
}

/**
 * Picking leaves the merge commits out, and with them what they change besides what git merges by itself: a solved
 * conflict, an adaptation. Refused before anything of it can be lost.
 */
async function refuseAlteredMerges({ git, root }: Repo, target: string, commit: string): Promise<void> {
  // For each merge its parents, then how it differs from git's own merge of them; of more than two git shows nothing.
  const merges = await say(git, root, ['log', '--merges', '--remerge-diff', '--no-show-signature', '--no-textconv', '--ignore-submodules=none', '--format=%x01%P', `${originRef(target)}..${commit}`]);
  const altered = merges
    .split('\x01')
    .slice(1)
    .some((merge) => {
      const end = merge.indexOf('\n');
      return merge.slice(0, end).split(' ').length > 2 || merge.slice(end).trim() !== '';
    });
  if (altered) {
    throw new QueueError('refused', 'This branch has a merge commit with changes of its own, which a cherry-pick queue would leave out. ' + `Make its changes anew as commits on a branch from origin/${target}, without a merge commit, then submit from there.`);
  }
}

/** Refuses, before it is queued, a commit that does not merge with the target. */
async function preflight({ git, root }: Repo, { target, strategy }: { target: string; strategy: NativeConfig['strategy'] }, commit: string): Promise<void> {
  const { code, stdout, stderr } = await git(['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', originRef(target), commit], root);
  if (code === 0) return;
  if (code !== 1) throw new QueueError('failed', `git merge-tree failed (git 2.38 or later is needed): ${stderr.trim().slice(0, 500)}`);
  // The tree comes first, then the files.
  const files = stdout.split('\0').slice(1).filter(Boolean);
  const remedy = strategy === 'merge' ? 'Update the worktree from it first.' : `Make its changes anew as commits on a branch from origin/${target}, without a merge commit.`;
  throw new QueueError('preflight-conflict', `This commit conflicts with the target branch. ${remedy}`, files);
}

/** The other entries in flight that touch the same files. */
async function overlapsOf(repo: Repo, target: string, commit: string, others: StoredEntry[]): Promise<Submission['overlaps']> {
  const mine = new Set(await changedFiles(repo, originRef(target), commit));
  const overlaps: Submission['overlaps'] = [];
  for (const other of others) {
    const files = (await changedFiles(repo, originRef(target), String(other.commit))).filter((file) => mine.has(file));
    if (files.length) overlaps.push({ entryId: other.id, files });
  }
  return overlaps;
}

/** An entry it does not know is one the queue counts as landed: nothing new may wait for one. */
function requireKnown(entries: StoredEntry[], after: string[]): void {
  const unknown = after.filter((id) => !entries.some((entry) => entry.id === id));
  if (unknown.length) {
    throw new QueueError('not-found', `The queue does not know ${unknown.join(', ')}, which this commit would wait for: ` + 'it was cancelled, or it landed long ago. Leave it out of after, or send that commit first.');
  }
}

const inFlight = ({ state }: StoredEntry): boolean => state === 'queued' || state === 'verifying';

/**
 * The entry this one replaces is over, and what waited for it waits for this one. A failure whose owner window is
 * over is not taken up: it goes with what waited for it.
 */
function replaceEntry(state: State, old: StoredEntry, id: string, emit: Emit): string[] {
  if (old.state === 'verifying') throw new QueueError('refused', 'This entry is being verified now. Wait, or pause the queue.');
  if (old.state === 'landed') return [];
  if (isFailure(old) && old.ownerExpiresAt !== null && old.ownerExpiresAt <= Date.now()) {
    const waiting = descendants(state.entries, old.id).filter((one) => one.state === 'queued');
    // Left among the rejected ones, it would be offered to a fixer again.
    return [close(old, 'cancelled', `owner window expired; superseded by ${id}`), ...waiting.map((one) => closeAndTell(one, { reason: 'cancelled', summary: `parent ${old.id} abandoned` }, emit))];
  }
  for (const entry of state.entries.filter((one) => one.state !== 'landed' && one.after.includes(old.id))) {
    entry.after = [...new Set(entry.after.map((dep) => (dep === old.id ? id : dep)))].filter((dep) => dep !== entry.id);
  }
  return [close(old, 'cancelled', `replaced by ${id}`)];
}

function newEntry(head: Head, request: SubmitRequest): StoredEntry {
  const name = slugOf(head);
  return {
    id: `${name}-${head.commit.slice(0, 8)}`,
    name,
    title: head.title,
    branch: head.branch,
    commit: head.commit,
    state: 'queued',
    reason: null,
    summary: null,
    submittedAt: Date.now(),
    finishedAt: null,
    landedCommit: null,
    verifySeconds: null,
    submittedBy: request.owner,
    session: request.session,
    after: [...new Set(request.after)],
    owner: null,
    ownerExpiresAt: null,
    priority: request.priority ?? 'normal',
    transfers: 0,
    claim: null,
    card: null,
  };
}

/** Puts the entry in the state, in place of the one of the same commit and branch; the refs that keep nothing now. */
function enqueue(state: State, entry: StoredEntry, replaces: string | undefined, emit: Emit): string[] {
  // Asked again under the lock: it may have been cancelled meanwhile.
  requireKnown(state.entries, entry.after);
  const at = state.entries.findIndex((one) => one.id === entry.id);
  if (state.entries.at(at)?.state === 'verifying' && at >= 0) throw new QueueError('refused', 'This commit is being verified now.');
  const old = state.entries.find((one) => one.id === replaces && one.id !== entry.id);
  const refs = old ? replaceEntry(state, old, entry.id, emit) : [];
  if (at >= 0) state.entries[at] = entry;
  else state.entries.push(entry);
  emit({ kind: 'submitted', entryId: entry.id, commit: entry.commit, detail: `priority=${entry.priority}` });
  return refs;
}

export async function submit(repo: Repo, folder: string, request: SubmitRequest): Promise<Submission> {
  const before = await findConfig(repo);
  // Offline, the branch as it was fetched last has to do.
  await fetchTarget(repo, before.target);
  const { target, text } = await findConfig(repo);
  const { strategy } = parseConfig(text);
  const head = await headOf(repo, folder);
  const { entries } = readState(repo.dir);
  if (entries.some((entry) => entry.commit === head.commit && entry.state === 'landed')) {
    throw new QueueError('refused', 'This commit has landed already.');
  }
  const entry = newEntry(head, request);
  requireKnown(entries, entry.after);
  if (strategy === 'cherry-pick') await refuseAlteredMerges(repo, target, head.commit);
  const waits = entries.some((one) => entry.after.includes(one.id) && one.state !== 'landed');
  if (!waits) await preflight(repo, { target, strategy }, head.commit);
  const others = entries.filter((one) => inFlight(one) && one.id !== entry.id && !entry.after.includes(one.id));
  const overlaps = await overlapsOf(repo, target, head.commit, others);
  await keep(repo, entryRef(entry.id), head.commit);
  const refs = await updateState(repo.dir, (state, emit) => enqueue(state, entry, request.replaces, emit)).catch(async (err: unknown) => {
    // Refused after all: its ref stays only when the same entry is in the queue already.
    if (!readState(repo.dir).entries.some((one) => one.id === entry.id)) await drop(repo, [entryRef(entry.id)]);
    throw err;
  });
  await drop(repo, refs);
  return { id: entry.id, name: entry.name, commit: entry.commit, overlaps };
}
