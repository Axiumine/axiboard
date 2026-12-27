// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files that every open pull request of a repository changes, only their paths, in one request: through gh, or for the
// merge requests through glab. The Overview compares them all with each other, and the page of one that is opened after
// that (pull-request-overlap.ts) finds here what it would ask. They are kept a few minutes.
import { graphql } from './gitlab/api';
import { targetFor as gitlabTarget } from './gitlab/mr-target';
import { dig, num, nodes, rows, str, type Node } from './gql-read';
import * as pr from './pull-requests';
import type { ChangedFiles } from '../common/pr-overlap';
import type { ForgeName } from '../../shared/src/remote/dto-overview';

export const KEPT_MS = 5 * 60_000;

/** `isCut`: there are more open ones than were read, or one of them changes more files than were read. */
export interface OpenFiles {
  ok: true;
  pulls: ChangedFiles[];
  isCut: boolean;
}
interface Failure {
  ok?: false;
  error: string;
  code: string;
}

/** As many as a page holds: a request with all of them costs GitHub one point. */
const GITHUB_FIRST = 100;
/** Those that changed last, where GitHub gives up on all of them: a large repository has large ones. */
const GITHUB_FEWER = 30;

const GITHUB_QUERY = `query($owner: String!, $repo: String!, $first: Int!) {
  repository(owner: $owner, name: $repo) {
    open: pullRequests(states: OPEN, first: $first, orderBy: { field: UPDATED_AT, direction: DESC }) {
      totalCount
      nodes { number title url files(first: 100) { pageInfo { hasNextPage } nodes { path } } }
    }
  }
}`;

/** GitLab gives every path of a merge request, so it is asked for fewer of them. */
const GITLAB_QUERY = `query($path: ID!) {
  project(fullPath: $path) {
    open: mergeRequests(state: opened, sort: UPDATED_DESC, first: 30) { count nodes { iid title webUrl diffStats { path } } }
  }
}`;

function filesIn(open: unknown, total: number, read: (node: Node) => ChangedFiles): OpenFiles {
  const pulls = nodes(open).map(read);
  return { ok: true, pulls, isCut: total > pulls.length || pulls.some(({ cut }) => cut) };
}

/** Where a folder's repository is, as one text, and how to read it there. */
type Place = { ok: true; key: string; read: () => Promise<OpenFiles | Failure> } | Failure;

async function onGitHub(dir: string, remote: string | null): Promise<Place> {
  const { target, failure } = await pr.targetFor(dir, remote);
  if (failure) return failure;
  return {
    ok: true,
    key: pr.repoArg(target).toLowerCase(),
    read: async () => {
      const ask = (first: number): ReturnType<typeof pr.graphql> => pr.graphql(target, GITHUB_QUERY, { owner: target.owner, repo: target.repo, first });
      let answer = await ask(GITHUB_FIRST);
      if (!answer.ok && pr.isGitHubTimeout(answer.error)) answer = await ask(GITHUB_FEWER);
      if (!answer.ok) return answer;
      const open = dig(answer.data, 'repository', 'open');
      return filesIn(open, num(dig(open, 'totalCount')), (node) => ({
        number: num(node.number),
        title: str(node.title),
        url: str(node.url),
        files: nodes(node.files).map((file) => str(file.path)),
        cut: dig(node, 'files', 'pageInfo', 'hasNextPage') === true,
      }));
    },
  };
}

async function onGitLab(dir: string, remote: string | null): Promise<Place> {
  const { target, failure } = await gitlabTarget(dir, remote);
  if (failure) return failure;
  return {
    ok: true,
    key: `${target.host}/${target.path}`.toLowerCase(),
    read: async () => {
      const answer = await graphql<Node>(target.host, GITLAB_QUERY, { path: target.path });
      if ('error' in answer) return answer;
      const open = dig(answer.data, 'project', 'open');
      if (!open) return { error: 'GitLab does not know this project, or your account cannot see it.', code: 'not-found' };
      return filesIn(open, num(dig(open, 'count')), (node) => ({
        number: Number(node.iid) || 0,
        title: str(node.title),
        url: str(node.webUrl),
        files: rows(node.diffStats).map((stat) => str(stat.path)),
        cut: false,
      }));
    },
  };
}

const kept = new Map<string, { at: number; files: Promise<OpenFiles | Failure> }>();

function keptAt(key: string, maxAge: number): Promise<OpenFiles | Failure> | null {
  const entry = kept.get(key);
  const age = entry ? Date.now() - entry.at : 0;
  return entry && age >= 0 && age < Math.min(maxAge, KEPT_MS) ? entry.files : null;
}

const placeOf = (dir: string, { forge, remote }: { forge: ForgeName; remote: string | null }): Promise<Place> => (forge === 'gitlab' ? onGitLab : onGitHub)(dir, remote);

/** The files of the open ones: those read less than `maxAge` ago will do. A failure is not kept. */
export async function openPullFiles(dir: string, { forge, remote, maxAge }: { forge: ForgeName; remote: string | null; maxAge: number }): Promise<OpenFiles | Failure> {
  const place = await placeOf(dir, { forge, remote });
  if (!place.ok) return place;
  const known = keptAt(place.key, maxAge);
  if (known) return known;
  const files = place.read();
  kept.set(place.key, { at: Date.now(), files });
  const answer = await files;
  if (!answer.ok && kept.get(place.key)?.files === files) kept.delete(place.key);
  return answer;
}

/** What is kept of them, and nothing asked; null when there is none. */
export async function keptPullFiles(dir: string, where: { forge: ForgeName; remote: string | null }): Promise<OpenFiles | null> {
  if (!kept.size) return null;
  const place = await placeOf(dir, where);
  const files = place.ok ? await keptAt(place.key, KEPT_MS) : null;
  return files?.ok ? files : null;
}

/** One of them was merged, closed or opened through the app. */
export function forgetPullFiles(): void {
  kept.clear();
}
