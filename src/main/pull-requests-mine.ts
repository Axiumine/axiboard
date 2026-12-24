// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the repositories of a project have for the user on GitHub: the open pull requests that wait for their review and
// those they opened, and the open issues assigned to them. One request for all the repositories of a host. Who the user is
// GitHub knows from gh's login, by `@me`: nothing here reads or keeps it. A review asked of a team of theirs counts, as
// GitHub's search says that it does.
import { askMany, type ManyRepos, type RepoAnswer } from './github-many';
import { bool, dig, nodes, num, str, text, type Node } from './gql-read';
import type { ErrorResult, NormalizedPullRequest } from './pull-requests';

/** More than a card shows of each kind. */
const MOST = 50;

/** A pull request of GitHub's, or a merge request of GitLab's, as the user's list has it. */
export interface MinePull {
  role: 'own' | 'review';
  number: number;
  title: string;
  author: string;
  draft: boolean;
  /** APPROVED, CHANGES_REQUESTED or REVIEW_REQUIRED. */
  review: NormalizedPullRequest['reviewDecision'];
  /** The state of GitHub's checks: SUCCESS, FAILURE, ERROR, PENDING, EXPECTED. */
  checks: NormalizedPullRequest['checks'];
  additions: number | null;
  deletions: number | null;
  updatedAt: string | null;
}

export interface MineIssue { number: number; title: string; labels: string[]; comments: number; createdAt: string | null }

/** What each repository has, by the name it was asked with; `isCut` when there are more than were read. */
export interface MineAnswer<T> { ok: true; repos: Record<string, { items: T[]; isCut: boolean } | ErrorResult> }

const PULL = `... on PullRequest {
  number title isDraft reviewDecision additions deletions updatedAt
  author { login }
  repository { nameWithOwner }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
}`;

const ISSUE = `... on Issue {
  number title createdAt
  comments { totalCount }
  labels(first: 10) { nodes { name } }
  repository { nameWithOwner }
}`;

/** The searches of a question, each by the name it has in the answer, and what to read of what they find. The user's own go last. */
interface Searches { words: Record<string, string>; node: string }

const PULLS: Searches = { words: { review: 'is:pr is:open review-requested:@me', own: 'is:pr is:open author:@me' }, node: PULL };
const ISSUES: Searches = { words: { mine: 'is:issue is:open assignee:@me' }, node: ISSUE };

/** The name a repository has now, for one whose remote still has the old one: GitHub's search does not follow it, as everything else does. */
const renamed = new Map<string, string>();
const keyOf = (host: string, slug: string): string => `${host}/${slug}`.toLowerCase();
const nameNow = (host: string, slug: string): string => renamed.get(keyOf(host, slug)) ?? slug;
const isSame = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

function askOnce({ host, slugs }: ManyRepos, { words, node }: Searches): ReturnType<typeof askMany> {
  const names = Object.keys(words);
  const where = slugs.map(slug => `repo:${nameNow(host, slug)}`).join(' ');
  return askMany({ host, slugs }, {
    fields: 'nameWithOwner',
    once: {
      body: names.map(name => `${name}: search(query: $${name}, type: ISSUE, first: ${MOST}) { issueCount nodes { ${node} } }`).join('\n'),
      declares: names.map(name => `$${name}: String!`).join(', '),
      variables: Object.fromEntries(names.map(name => [name, `${words[name] ?? ''} ${where}`])),
    },
  });
}

function learnNames(host: string, repos: ReadonlyMap<string, RepoAnswer>): void {
  for (const [slug, answer] of repos) {
    const name = answer.ok ? str(answer.node.nameWithOwner) : '';
    if (name && !isSame(name, nameNow(host, slug))) renamed.set(keyOf(host, slug), name);
  }
}

async function search<T extends { number: number }>(repos: ManyRepos, searches: Searches, read: (name: string, node: Node) => T): Promise<MineAnswer<T> | ErrorResult> {
  const { host } = repos;
  const namesNow = (): string => repos.slugs.map(slug => nameNow(host, slug)).join(' ');
  const asked = namesNow();
  let answer = await askOnce(repos, searches);
  if (answer.ok) learnNames(host, answer.repos);
  // Once more, by their names of now, learned here or by another question meanwhile.
  if (answer.ok && namesNow() !== asked) answer = await askOnce(repos, searches);
  if (!answer.ok) return answer;
  const { data } = answer;
  const found = Object.keys(searches.words).map((name) => {
    const all = nodes(data[name]);
    return { all: all.map(node => ({ in: str(dig(node, 'repository', 'nameWithOwner')), item: read(name, node) })), isCut: num(dig(data, name, 'issueCount')) > all.length };
  });
  const isCut = found.some(one => one.isCut);
  const itemsIn = (slug: string): T[] => {
    const items = found.flatMap(({ all }) => all).filter(each => isSame(each.in, nameNow(host, slug))).map(({ item }) => item);
    // One that two searches found is what the later of them says.
    return [...new Map(items.map(item => [item.number, item])).values()];
  };
  return { ok: true, repos: Object.fromEntries([...answer.repos].map(([slug, one]) => [slug, one.ok ? { items: itemsIn(slug), isCut } : one])) };
}

const pullOf = (role: MinePull['role'], node: Node): MinePull => ({
  role,
  number: num(node.number),
  title: str(node.title),
  author: str(dig(node, 'author', 'login')) || 'ghost',
  draft: bool(node.isDraft),
  review: text(node.reviewDecision),
  checks: text(dig(nodes(node.commits).at(0), 'commit', 'statusCheckRollup', 'state')),
  additions: num(node.additions),
  deletions: num(node.deletions),
  updatedAt: text(node.updatedAt),
});

/** Those that wait for the user's review, and those the user opened. */
export const pullsForMe = (repos: ManyRepos): Promise<MineAnswer<MinePull> | ErrorResult> =>
  search(repos, PULLS, (name, node) => pullOf(name === 'own' ? 'own' : 'review', node));

export const issuesForMe = (repos: ManyRepos): Promise<MineAnswer<MineIssue> | ErrorResult> => search(repos, ISSUES, (_, node) => ({
  number: num(node.number),
  title: str(node.title),
  labels: nodes(node.labels).map(label => str(label.name)),
  comments: num(dig(node, 'comments', 'totalCount')),
  createdAt: text(node.createdAt),
}));

/** The default branch of each repository; empty for one with nothing in it yet. */
export async function defaultBranches(repos: ManyRepos): Promise<{ ok: true; repos: Record<string, { branch: string } | ErrorResult> } | ErrorResult> {
  const answer = await askMany(repos, { fields: 'defaultBranchRef { name }' });
  if (!answer.ok) return answer;
  return { ok: true, repos: Object.fromEntries([...answer.repos].map(([slug, one]) => [slug, one.ok ? { branch: str(dig(one.node, 'defaultBranchRef', 'name')) } : one])) };
}
