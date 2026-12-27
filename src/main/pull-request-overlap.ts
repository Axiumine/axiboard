// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The other open pull requests that change the same files as the one being opened: one GraphQL request, through gh
// (pull-requests.ts) or, for a merge request, through glab (gitlab/merge-request-overlap.ts). Only paths are read.
// An answer is kept a few minutes, and nothing is asked again on a timer.

import { gitlabOverlap } from './gitlab/merge-request-overlap';
import { keptPullFiles } from './open-pull-files';
import * as pr from './pull-requests';
import { overlapOf } from '../common/pr-overlap';
import type { ChangedFiles, Overlaps } from '../common/pr-overlap';
import { fieldsIn } from '../common/unknown-values';

export const KEPT_MS = 5 * 60_000;
// As many as one page holds: it costs GitHub the same one point as 30 do.
const OTHERS = 100;

const FILES = 'files(first: 100) { pageInfo { hasNextPage } nodes { path } }';

const OVERLAP_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    own: pullRequest(number: $number) { ${FILES} }
    open: pullRequests(states: OPEN, first: ${OTHERS}, orderBy: { field: UPDATED_AT, direction: DESC }) {
      totalCount
      nodes { number title url ${FILES} }
    }
  }
}`;

interface FilesNode {
  files?: { pageInfo: { hasNextPage: boolean }; nodes: { path: string }[] } | null;
}

interface OtherNode extends FilesNode {
  number: number;
  title: string;
  url: string;
}

interface OverlapData {
  repository: { own?: FilesNode | null; open: { totalCount: number; nodes: OtherNode[] } };
}

function filesOf(node: FilesNode): Pick<ChangedFiles, 'files' | 'cut'> {
  if (!node.files) return { files: [], cut: false };
  return { files: node.files.nodes.map((file) => file.path), cut: node.files.pageInfo.hasNextPage };
}

async function githubOverlap(dir: string, remote: string | null, number: number) {
  const { target, failure } = await pr.targetFor(dir, remote);
  if (failure) return failure;
  const answer = await pr.graphql<OverlapData>(target, OVERLAP_QUERY, { owner: target.owner, repo: target.repo, number });
  if (!answer.ok) return answer;
  const { own, open } = answer.data.repository;
  if (!own) return { error: 'GitHub has no such pull request', code: 'gh-failed' };
  const others = open.nodes.filter((node) => node.number !== number).map((node) => ({ number: node.number, title: node.title, url: node.url, ...filesOf(node) }));
  // The one opened is open too: it counts in totalCount.
  return overlapOf(filesOf(own), others, open.totalCount - 1 > others.length);
}

type Answer = Overlaps | { error: string; code?: string };

/** The answers by folder, remote and number, with when they were asked. Tests empty it. */
export const kept = new Map<string, { at: number; answer: Promise<Answer> }>();

interface OverlapDeps {
  getSetting: (key: 'global') => { overlappingPulls?: boolean } | null | undefined;
  log: { warn: (...args: unknown[]) => void };
}

/** From the files the Overview has just compared, when this one is among them; null when it is not. */
async function known(dir: string, forge: 'github' | 'gitlab', remote: string | null, number: number): Promise<Answer | null> {
  const files = await keptPullFiles(dir, { forge, remote });
  const own = files?.pulls.find((pull) => pull.number === number);
  return files && own
    ? overlapOf(
        own,
        files.pulls.filter((pull) => pull !== own),
        files.isCut,
      )
    : null;
}

/** One request at most; a failure shows nothing in the view, so it goes to the log. */
async function read(dir: string, opts: Record<string, unknown>, number: number, log: OverlapDeps['log']): Promise<Answer> {
  const remote = typeof opts.remote === 'string' && opts.remote ? opts.remote : null;
  const found = await known(dir, opts.forge === 'gitlab' ? 'gitlab' : 'github', remote, number);
  if (found) return found;
  const answer: Answer = opts.forge === 'gitlab' ? await gitlabOverlap(dir, remote, number) : await githubOverlap(dir, remote, number);
  if ('error' in answer) log.warn('[pull-requests] overlapping files:', answer.error);
  return answer;
}

/** What the page of an open pull request asks for: { forge, remote, number }. With the switch off, nothing is read. */
export async function overlapping(dir: string, options: unknown, { getSetting, log }: OverlapDeps): Promise<Answer> {
  if (getSetting('global')?.overlappingPulls === false) return { ok: true, items: [], incomplete: false };
  const opts = fieldsIn(options);
  const number = pr.validNumber(opts.number);
  if (!number) return { error: 'Not a pull request number', code: 'bad-request' };
  const key = [dir, opts.forge, opts.remote, number].join('\n');
  const now = Date.now();
  for (const [old, entry] of kept) if (now - entry.at >= KEPT_MS) kept.delete(old);
  let entry = kept.get(key);
  if (!entry) {
    // The promise is kept, so a page painted again while GitHub answers does not ask twice.
    entry = { at: now, answer: read(dir, opts, number, log) };
    kept.set(key, entry);
  }
  return entry.answer;
}
