// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the projects of a GitLab server have for the user, as pull-requests-mine.ts says it of GitHub: the open merge
// requests that wait for their review, those they opened, and the open issues assigned to them; with the first, the merge
// requests of anybody that were merged last. One request for all the projects of a server, which says itself who the user
// of glab's login is.
import { dig, isObject, nodes, num, str, text, type Node } from '../gql-read';
import { MOST_MERGED, type MergedPull, type MineAnswer, type MineIssue, type MinePull, type OpenPull } from '../pull-requests-mine';
import { graphql, restGet } from './api';
import type { GlabError } from './glab';
import { rowOf } from './issues';
import { isList } from '../../common/unknown-values';

/** `slugs` are the projects' whole paths, as their remotes say. */
export interface ManyProjects { host: string; slugs: readonly string[] }

/** More than a card shows of each kind. */
const MOST = 50;
const MOST_ISSUES = 100;

const BASE = 'iid title draft createdAt updatedAt author { username } project { fullPath } headPipeline { status } diffStatsSummary { additions deletions }';
/** What an older server, or one without a licence, may not know: then it refuses the whole question. */
const MORE = 'approved approvalsLeft reviewers(first: 20) { nodes { username mergeRequestInteraction { reviewState } } }';
/** The last merged ones of a project: an older server does not know this order. */
const MERGED = `mergeRequests(state: merged, sort: MERGED_AT_DESC, first: ${MOST_MERGED}) { nodes { iid title mergedAt author { username } } }`;
/** The servers that did. */
const plain = new Set<string>();

/** What to ask of a merge request, and of a project. */
interface Fields { of: string; within: string }
const WHOLE: Fields = { of: `${BASE} ${MORE}`, within: MERGED };
const LESS: Fields = { of: BASE, within: '' };

function queryOf(slugs: readonly string[], { of: fields, within }: Fields): { query: string; variables: Record<string, string> } {
  const list = (name: string): string => `${name}(state: opened, sort: UPDATED_DESC, first: ${MOST}) { pageInfo { hasNextPage } nodes { ${fields} } }`;
  const declares = slugs.map((_, at) => `$p${at}: ID!`).join(', ');
  const projects = slugs.map((_, at) => `p${at}: project(fullPath: $p${at}) { fullPath ${within} }`).join('\n');
  return {
    query: `query(${declares}) {
  currentUser { username review: ${list('reviewRequestedMergeRequests')} own: ${list('authoredMergeRequests')} }
  ${projects}
}`,
    variables: Object.fromEntries(slugs.map((slug, at) => [`p${at}`, slug])),
  };
}

async function ask({ host, slugs }: ManyProjects): Promise<{ ok: true; data: Node } | GlabError> {
  const put = (fields: Fields): ReturnType<typeof graphql<Node>> => {
    const { query, variables } = queryOf(slugs, fields);
    return graphql<Node>(host, query, variables);
  };
  if (plain.has(host)) return put(LESS);
  const whole = await put(WHOLE);
  if (!('error' in whole) || whole.code !== 'glab-failed') return whole;
  const less = await put(LESS);
  if (!('error' in less)) plain.add(host);
  return less;
}

/** The state of its last pipeline in GitHub's words; one that was skipped or cancelled says nothing. */
function checksOf(status: string): OpenPull['checks'] {
  if (!status || ['SKIPPED', 'CANCELED', 'CANCELING'].includes(status)) return null;
  if (status === 'SUCCESS') return status;
  return status === 'FAILED' ? 'FAILURE' : 'PENDING';
}

/** What each reviewer said of it. */
const reviewsOf = (node: Node): { by: string; state: string }[] =>
  nodes(node.reviewers).map(one => ({ by: str(one.username), state: str(dig(one, 'mergeRequestInteraction', 'reviewState')) }));

function reviewOf(node: Node): OpenPull['review'] {
  if (reviewsOf(node).some(({ state }) => state === 'REQUESTED_CHANGES')) return 'CHANGES_REQUESTED';
  if (num(node.approvalsLeft) > 0) return 'REVIEW_REQUIRED';
  return node.approved === true ? 'APPROVED' : null;
}

function pullOf(role: OpenPull['role'], node: Node): OpenPull {
  const lines = node.diffStatsSummary;
  return {
    role,
    number: Number(node.iid) || 0,
    title: str(node.title),
    author: str(dig(node, 'author', 'username')),
    draft: node.draft === true,
    review: reviewOf(node),
    checks: checksOf(str(dig(node, 'headPipeline', 'status'))),
    additions: isObject(lines) ? num(lines.additions) : null,
    deletions: isObject(lines) ? num(lines.deletions) : null,
    createdAt: text(node.createdAt),
    updatedAt: text(node.updatedAt),
  };
}

const mergedOf = (node: Node): MergedPull =>
  ({ role: 'merged', number: Number(node.iid) || 0, title: str(node.title), author: str(dig(node, 'author', 'username')), mergedAt: text(node.mergedAt) });

/** The user gave their review: GitLab goes on listing it among those asked of them, where GitHub does not. */
const DONE = new Set(['REVIEWED', 'REQUESTED_CHANGES', 'APPROVED']);

const UNKNOWN: GlabError = { error: 'GitLab does not know this project, or your account cannot see it.', code: 'not-found' };

interface Placed<T> { in: string; item: T }

/** What of `all` is in a project, by the path it was asked with. */
const within = <T>(slug: string, all: readonly Placed<T>[]): T[] => all.filter(one => one.in.toLowerCase() === slug.toLowerCase()).map(({ item }) => item);

const byProject = <T>(slugs: readonly string[], all: readonly Placed<T>[], isCut: boolean): MineAnswer<T>['repos'] =>
  Object.fromEntries(slugs.map(slug => [slug, { items: within(slug, all), isCut }]));

/** Those that wait for the user's review, those the user opened, and the last merged ones. */
export async function mergeRequestsForMe(projects: ManyProjects): Promise<MineAnswer<MinePull> | GlabError> {
  const answer = await ask(projects);
  if ('error' in answer) return answer;
  const { data } = answer;
  const user = data.currentUser;
  if (!isObject(user)) return { error: `Sign in to GitLab with "glab auth login --hostname ${projects.host}" in a terminal, then try again.`, code: 'glab-auth' };
  const me = str(user.username);
  const waits = (node: Node): boolean => !reviewsOf(node).some(({ by, state }) => by === me && DONE.has(state));
  const own = nodes(user.own);
  const ids = new Set(own.map(node => `${str(dig(node, 'project', 'fullPath'))}!${str(node.iid)}`));
  const review = nodes(user.review).filter(node => waits(node) && !ids.has(`${str(dig(node, 'project', 'fullPath'))}!${str(node.iid)}`));
  const placed = (role: OpenPull['role'], list: Node[]): Placed<MinePull>[] => list.map(node => ({ in: str(dig(node, 'project', 'fullPath')), item: pullOf(role, node) }));
  const isCut = [user.review, user.own].some(list => dig(list, 'pageInfo', 'hasNextPage') === true);
  const open = [...placed('review', review), ...placed('own', own)];
  const ofProject = (slug: string, at: number): MineAnswer<MinePull>['repos'][string] => {
    const project = data[`p${at}`];
    return isObject(project) ? { items: [...within(slug, open), ...nodes(project.mergeRequests).map(mergedOf)], isCut } : UNKNOWN;
  };
  return { ok: true, repos: Object.fromEntries(projects.slugs.map((slug, at) => [slug, ofProject(slug, at)])) };
}

/** The project an issue of a list for all of them is in: “group/shop#12” without its number. */
const projectIn = (issue: unknown): string => str(dig(issue, 'references', 'full')).replace(/#\d+$/, '');

export async function gitlabIssuesForMe({ host, slugs }: ManyProjects): Promise<MineAnswer<MineIssue> | GlabError> {
  const answer = await restGet({ host }, `issues?scope=assigned_to_me&state=opened&per_page=${MOST_ISSUES}`);
  if ('error' in answer) return answer;
  const all = (isList(answer.json) ? answer.json : []).map((issue) => {
    const { number, title, labels, comments, createdAt } = rowOf(host, issue);
    return { in: projectIn(issue), item: { number, title, labels: labels.map(({ name }) => name), comments, createdAt } };
  });
  return { ok: true, repos: byProject(slugs, all, answer.nextPage !== null) };
}
