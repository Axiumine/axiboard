// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pull-request-search.js — what the Pull Requests view's search looks through
// beyond what a row already has (its title and number): each pull request's
// description, its comments (the conversation's, the reviews' and the review
// threads'), and the paths of its changed files. Never the code: no diff is
// read here.
//
// The view asks for the pull requests it shows and has not read yet (or that
// changed since), a few at a time: one GraphQL request through gh reads up to
// MAX_NUMBERS of them, one alias each, and a pull request with more than 100
// files reads the rest of their paths 100 at a time, up to the 3000 GitHub
// lists. Like pull-request-detail.js it goes through pull-requests.js (its
// runner and its repository), so a test's fake gh answers here too.

import * as pr from './pull-requests';
import type { GqlConnection } from './pull-requests';
import { isList } from '../common/unknown-values';

interface BodyNode {
  body?: unknown;
}

interface ThreadNode {
  comments?: GqlConnection<BodyNode> | null;
}

/** One pull request as the texts query answers it. */
export interface TextsNode {
  number: number;
  updatedAt?: string | null;
  body?: unknown;
  comments?: GqlConnection<BodyNode> | null;
  reviews?: GqlConnection<BodyNode> | null;
  reviewThreads?: GqlConnection<ThreadNode> | null;
  files?: GqlConnection<{ path?: unknown }> | null;
}

/** One pull request's texts, as textsOf reads them. */
export interface PullRequestTexts {
  number: number;
  updatedAt: string | null;
  body: string;
  comments: string[];
  files: string[];
  truncated: boolean;
}

export const MAX_NUMBERS = 20;
const FILES_PAGE = 100;
const MAX_FILE_PAGES = 30; // 3000 files, as many as GitHub lists
const COMMENTS = 100;
const REVIEWS = 50;
const THREADS = 50;
const THREAD_COMMENTS = 30;

const TEXT_FIELDS = `number updatedAt body
  comments(first: ${COMMENTS}) { totalCount nodes { body } }
  reviews(first: ${REVIEWS}) { totalCount nodes { body } }
  reviewThreads(first: ${THREADS}) { totalCount nodes { comments(first: ${THREAD_COMMENTS}) { totalCount nodes { body } } } }
  files(first: ${FILES_PAGE}) { totalCount pageInfo { hasNextPage endCursor } nodes { path } }`;

/** One request for `count` pull requests: $n0…$nX, aliased p0…pX. */
export function textsQuery(count: number): string {
  const vars = Array.from({ length: count }, (_, i) => `$n${i}: Int!`).join(', ');
  const fields = Array.from({ length: count }, (_, i) => `p${i}: pullRequest(number: $n${i}) { ...Texts }`).join('\n    ');
  return `query($owner: String!, $repo: String!, ${vars}) {
  repository(owner: $owner, name: $repo) {
    ${fields}
  }
}

fragment Texts on PullRequest {
  ${TEXT_FIELDS}
}`;
}

export const FILES_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      files(first: ${FILES_PAGE}, after: $after) { pageInfo { hasNextPage endCursor } nodes { path } }
    }
  }
}`;

function bodies(connection: GqlConnection<BodyNode> | null | undefined): string[] {
  return ((connection && connection.nodes) || []).map((node) => node && node.body).filter((body): body is string => typeof body === 'string' && !!body.trim());
}

function more(connection: GqlConnection<unknown> | null | undefined): boolean {
  return !!connection && (connection.totalCount || 0) > (connection.nodes || []).length;
}

function filePaths(connection: GqlConnection<{ path?: unknown }> | null | undefined): string[] {
  return (connection?.nodes || []).map((f) => f?.path).filter((p): p is string => typeof p === 'string' && !!p);
}

/** Where the next page of a connection starts; nothing after the last one. */
const nextPage = (pageInfo: GqlConnection<unknown>['pageInfo']): string | null | undefined => (pageInfo?.hasNextPage ? pageInfo.endCursor : null);

/**
 * One pull request's texts: { number, updatedAt, body, comments, files,
 * truncated }. `comments` holds every message's text, empty ones left out;
 * `truncated` says some comments or files were beyond what was read.
 */
export function textsOf(node: TextsNode): PullRequestTexts {
  const comments = [...bodies(node.comments), ...bodies(node.reviews)];
  let truncated = more(node.comments) || more(node.reviews) || more(node.reviewThreads);
  for (const thread of node.reviewThreads?.nodes || []) {
    if (!thread) continue;
    comments.push(...bodies(thread.comments));
    if (more(thread.comments)) truncated = true;
  }
  return {
    number: node.number,
    updatedAt: node.updatedAt || null,
    body: typeof node.body === 'string' ? node.body : '',
    comments,
    files: filePaths(node.files),
    truncated,
  };
}

/** The numbers asked for, each a pull request number, once; null when the list is not one. */
export function validNumbers(value: unknown): number[] | null {
  if (!isList(value) || !value.length || value.length > MAX_NUMBERS) return null;
  const numbers: number[] = [];
  for (const item of value) {
    const n = pr.validNumber(item);
    if (!n) return null;
    if (!numbers.includes(n)) numbers.push(n);
  }
  return numbers;
}

interface FilesData {
  repository: { pullRequest?: { files?: GqlConnection<{ path?: unknown }> | null } | null };
}

/** The paths after the first 100 of a pull request with more files. */
async function restOfFiles(target: pr.RepoTarget, number: number, after: string): Promise<{ paths: string[]; failure?: pr.ErrorResult; more?: boolean }> {
  const paths: string[] = [];
  let cursor: string | null | undefined = after;
  for (let page = 1; page < MAX_FILE_PAGES && cursor; page++) {
    const answer: pr.GraphqlResult<FilesData> = await pr.graphql(target, FILES_QUERY, { owner: target.owner, repo: target.repo, number, after: cursor });
    if (!answer.ok) return { paths, failure: answer };
    const files: GqlConnection<{ path?: unknown }> | null | undefined = answer.data.repository.pullRequest?.files;
    if (!files) break;
    paths.push(...filePaths(files));
    cursor = nextPage(files.pageInfo);
  }
  return { paths, more: !!cursor };
}

/** One pull request's texts, with the paths of all its files, or the failure of reading the rest of them. */
async function allTexts(target: pr.RepoTarget, node: TextsNode): Promise<{ item: PullRequestTexts; failure?: undefined } | { failure: pr.ErrorResult; item?: undefined }> {
  const item = textsOf(node);
  const after = nextPage(node.files?.pageInfo);
  if (after) {
    const rest = await restOfFiles(target, item.number, after);
    if (rest.failure) return { failure: rest.failure };
    item.files.push(...rest.paths);
    if (rest.more) item.truncated = true;
  }
  return { item };
}

/**
 * The texts of up to MAX_NUMBERS pull requests: { ok, items } in the order
 * asked, or an error result.
 */
export async function texts(dir: string, { remote = null, numbers }: { remote?: string | null; numbers?: unknown } = {}) {
  const wanted = validNumbers(numbers);
  if (!wanted) return { error: `Ask for 1 to ${MAX_NUMBERS} pull request numbers`, code: 'bad-request' };
  const { target, failure } = await pr.targetFor(dir, remote || null);
  if (failure) return failure;
  const variables: Record<string, unknown> = { owner: target.owner, repo: target.repo };
  wanted.forEach((n, i) => {
    variables[`n${i}`] = n;
  });
  const answer = await pr.graphql<{ repository: Record<string, TextsNode | null> }>(target, textsQuery(wanted.length), variables);
  if (!answer.ok) return answer;
  const items: PullRequestTexts[] = [];
  for (let i = 0; i < wanted.length; i++) {
    const node = answer.data.repository[`p${i}`];
    if (!node) continue;
    const read = await allTexts(target, node);
    if (read.failure) return read.failure;
    items.push(read.item);
  }
  return { ok: true, items };
}
