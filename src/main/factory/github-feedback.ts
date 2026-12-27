// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// github-feedback.ts: what people say on a pull request of the factory (the reviews that ask for changes, and the threads on its lines that
// nobody resolved), and the pull request that undoes one that was merged.
import { fieldsOf } from '../../common/unknown-values';
import { str } from '../gql-read';
import { READ_MS, WRITE_MS, fields, list, login, number, ok, parse, target } from './gh-call';
import type { RunGh, Target } from './gh-call';
import { commitChecks } from './github-checks';
import type { Checks } from './github-checks';

/** One thing a reviewer wrote: where in the code it is about (empty for the whole change), and when. */
interface PrComment {
  author: string;
  where: string;
  body: string;
  at: string;
}

const FEEDBACK_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) {
    reviews(last: 50, states: [CHANGES_REQUESTED]) { nodes { author { login } body submittedAt } }
    reviewThreads(last: 50) { nodes { isResolved comments(first: 20) { nodes { author { login } body path line createdAt } } } }
  } }
}`;

const REVERT = `mutation($id: ID!, $title: String!, $body: String!) {
  revertPullRequest(input: { pullRequestId: $id, draft: true, title: $title, body: $body }) { revertPullRequest { number url } }
}`;

async function graphql(run: RunGh, t: Target, request: { query: string; variables: Record<string, unknown> }, timeoutMs = READ_MS): Promise<Record<string, unknown>> {
  const args = ['api', 'graphql', ...t.hostArgs, '--input', '-'];
  const out = await ok(run, args, { input: JSON.stringify(request), timeoutMs });
  return fields(fields(parse(out, 'the pull request')).data);
}

const nodes = (connection: unknown): Record<string, unknown>[] => list(fields(connection).nodes).map(fields);

/** `src/a.ts:12`; a comment on a line that is no longer there has the file alone. */
function placeOf({ path, line }: Record<string, unknown>): string {
  return typeof line === 'number' ? `${str(path)}:${line}` : str(path);
}

/** What reviewers asked for on the pull request and nobody marked as resolved, oldest first. */
async function prFeedback(run: RunGh, repo: string, n: number): Promise<PrComment[]> {
  const t = target(repo);
  const [, owner, name] = t.apiBase.split('/');
  const data = await graphql(run, t, { query: FEEDBACK_QUERY, variables: { owner, name, number: Number(number(n)) } });
  const pr = fields(fields(data.repository).pullRequest);
  const reviews = nodes(pr.reviews).map((one) => ({ author: login(one.author), where: '', body: str(one.body).trim(), at: str(one.submittedAt) }));
  const threads = nodes(pr.reviewThreads)
    .filter((thread) => thread.isResolved !== true)
    .flatMap((thread) => nodes(thread.comments));
  const inline = threads.map((one) => ({ author: login(one.author), where: placeOf(one), body: str(one.body).trim(), at: str(one.createdAt) }));
  const said = [...reviews, ...inline].filter(({ body }) => body !== '');
  said.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return said;
}

/** The checks of the commit a merge commit came after: the base branch as it was before the merge. */
async function checksBefore(run: RunGh, repo: string, commit: string): Promise<Checks> {
  const t = target(repo);
  const answer = fields(parse(await ok(run, ['api', `${t.apiBase}/commits/${encodeURIComponent(commit)}`, ...t.hostArgs]), 'the commit'));
  return commitChecks(run, repo, str(fieldsOf(list(answer.parents).at(0)).sha));
}

/** Has GitHub open a draft pull request that undoes a merged one: its own branch, and nothing is merged. */
async function revertPr(run: RunGh, repo: string, n: number, text: { title: string; body: string }): Promise<{ number: number; url: string }> {
  const t = target(repo);
  const id = str(fields(parse(await ok(run, ['pr', 'view', number(n), '-R', t.repo, '--json', 'id']), 'the pull request')).id);
  const made = fields(fields((await graphql(run, t, { query: REVERT, variables: { id, ...text } }, WRITE_MS)).revertPullRequest).revertPullRequest);
  return { number: Number(made.number), url: str(made.url) };
}

export { checksBefore, prFeedback, revertPr };
export type { PrComment };
