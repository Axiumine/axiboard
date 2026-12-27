// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the projects of a GitLab server have for the user, as pull-requests-mine.ts says it of GitHub: the open merge
// requests that wait for their review, those they opened, and the open issues assigned to them; with the first, the merge
// requests of anybody that were merged last. One request for all the projects of a server, or one for each group of them when
// they are many; the server says itself who the user of glab's login is.
import { mapLimit } from '../disk-usage';
import { dig, isObject, nodes, num, str, text, type Node } from '../gql-read';
import { MOST_MERGED, type MergedPull, type MineAnswer, type MineIssue, type MinePull, type OpenPull } from '../pull-requests-mine';
import { graphql, projectEndpoint, restGet } from './api';
import type { GlabError } from './glab';
import { rowOf } from './issues';
import { isList } from '../../common/unknown-values';

/** `slugs` are the projects' whole paths, as their remotes say. */
export interface ManyProjects {
  host: string;
  slugs: readonly string[];
}

/** More than a card shows of each kind. */
const MOST = 50;
const MOST_ISSUES = 100;
/** The projects of one question: GitLab refuses one that is too complex, and the merged ones of each project add to that. */
const PROJECTS_AT_ONCE = 10;
/** Requests at a time to a server, when it takes several. */
const AT_ONCE = 3;

const BASE = 'iid title draft createdAt updatedAt author { username } project { fullPath } headPipeline { status } diffStatsSummary { additions deletions }';
/** What an older server, or one without a licence, may not know: then it refuses the whole question. */
const MORE = 'approved approvalsLeft approvedBy(first: 1) { nodes { username } } reviewers(first: 20) { nodes { username mergeRequestInteraction { reviewState } } }';
/** The last merged ones of a project: an older server does not know this order. */
const MERGED = `mergeRequests(state: merged, sort: MERGED_AT_DESC, first: ${MOST_MERGED}) { nodes { iid title mergedAt author { username } } }`;
/** The servers that did, and what they say of a field, an argument or a value they do not know. */
const plain = new Set<string>();
const NOT_KNOWN = /doesn.t exist on type|doesn.t accept argument|has an invalid value/i;
const TOO_COMPLEX = /complexity/i;

/** What to ask of a merge request, and of a project. */
interface Fields {
  of: string;
  within: string;
}
const WHOLE: Fields = { of: `${BASE} ${MORE}`, within: MERGED };
const LESS: Fields = { of: BASE, within: '' };

/** One question about some of the projects: those from the place `from` on. The first has the user's own lists too. */
function queryOf(slugs: readonly string[], { of: fields, within }: Fields, from: number): { query: string; variables: Record<string, string> } {
  const list = (name: string): string => `${name}(state: opened, sort: UPDATED_DESC, first: ${MOST}) { pageInfo { hasNextPage } nodes { ${fields} } }`;
  const user = from === 0 ? `currentUser { username review: ${list('reviewRequestedMergeRequests')} own: ${list('authoredMergeRequests')} }` : '';
  const names = slugs.map((_, at) => `p${from + at}`);
  const declares = names.map((name) => `$${name}: ID!`).join(', ');
  const projects = names.map((name) => `${name}: project(fullPath: $${name}) { fullPath ${within} }`).join('\n');
  return {
    query: `query(${declares}) {
  ${user}
  ${projects}
}`,
    variables: Object.fromEntries(slugs.map((slug, at) => [`p${from + at}`, slug])),
  };
}

type Asked = { ok: true; data: Node } | GlabError;

/** Asks about all the projects, a group at a time, and gives one answer. */
async function askFor({ host, slugs }: ManyProjects, fields: Fields): Promise<Asked> {
  const starts = Array.from({ length: Math.ceil(slugs.length / PROJECTS_AT_ONCE) }, (_, at) => at * PROJECTS_AT_ONCE);
  const answers = await mapLimit(starts, AT_ONCE, (from) => {
    const { query, variables } = queryOf(slugs.slice(from, from + PROJECTS_AT_ONCE), fields, from);
    return graphql<Node>(host, query, variables);
  });
  const data: Node = {};
  for (const answer of answers) {
    if ('error' in answer) return answer;
    Object.assign(data, answer.data);
  }
  return { ok: true, data };
}

/** A server that is slow or fails is not one that knows less: that failure is the answer, and what was read before stays. */
async function ask(projects: ManyProjects): Promise<Asked> {
  const { host } = projects;
  if (plain.has(host)) return askFor(projects, LESS);
  const whole = await askFor(projects, WHOLE);
  if (!('error' in whole)) return whole;
  const knowsLess = NOT_KNOWN.test(whole.error);
  if (!knowsLess && !TOO_COMPLEX.test(whole.error)) return whole;
  const less = await askFor(projects, LESS);
  if (knowsLess && !('error' in less)) plain.add(host);
  return less;
}

/** The state of its last pipeline in GitHub's words; one that was skipped or cancelled says nothing. */
function checksOf(status: string): OpenPull['checks'] {
  if (!status || ['SKIPPED', 'CANCELED', 'CANCELING'].includes(status)) return null;
  if (status === 'SUCCESS') return status;
  return status === 'FAILED' ? 'FAILURE' : 'PENDING';
}

/** What each reviewer said of it. */
const reviewsOf = (node: Node): { by: string; state: string }[] => nodes(node.reviewers).map((one) => ({ by: str(one.username), state: str(dig(one, 'mergeRequestInteraction', 'reviewState')) }));

function reviewOf(node: Node): OpenPull['review'] {
  if (reviewsOf(node).some(({ state }) => state === 'REQUESTED_CHANGES')) return 'CHANGES_REQUESTED';
  if (num(node.approvalsLeft) > 0) return 'REVIEW_REQUIRED';
  // Where no approval is required GitLab says that it is approved, though nobody did.
  return node.approved === true && nodes(node.approvedBy).length ? 'APPROVED' : null;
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

const mergedOf = (node: Node): MergedPull => ({ role: 'merged', number: Number(node.iid) || 0, title: str(node.title), author: str(dig(node, 'author', 'username')), mergedAt: text(node.mergedAt) });

/** The user gave their review: GitLab goes on listing it among those asked of them, where GitHub does not. */
const DONE = new Set(['REVIEWED', 'REQUESTED_CHANGES', 'APPROVED']);

const UNKNOWN: GlabError = { error: 'GitLab does not know this project, or your account cannot see it.', code: 'not-found' };

interface Placed<T> {
  in: string;
  item: T;
}

/** What of `all` is in a project, by the path it was asked with. */
const within = <T>(slug: string, all: readonly Placed<T>[]): T[] => all.filter((one) => one.in.toLowerCase() === slug.toLowerCase()).map(({ item }) => item);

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
  const ids = new Set(own.map((node) => `${str(dig(node, 'project', 'fullPath'))}!${str(node.iid)}`));
  const review = nodes(user.review).filter((node) => waits(node) && !ids.has(`${str(dig(node, 'project', 'fullPath'))}!${str(node.iid)}`));
  const placed = (role: OpenPull['role'], list: Node[]): Placed<MinePull>[] => list.map((node) => ({ in: str(dig(node, 'project', 'fullPath')), item: pullOf(role, node) }));
  const isCut = [user.review, user.own].some((list) => dig(list, 'pageInfo', 'hasNextPage') === true);
  const open = [...placed('review', review), ...placed('own', own)];
  const ofProject = (slug: string, at: number): MineAnswer<MinePull>['repos'][string] => {
    const project = data[`p${at}`];
    return isObject(project) ? { items: [...within(str(project.fullPath) || slug, open), ...nodes(project.mergeRequests).map(mergedOf)], isCut } : UNKNOWN;
  };
  return { ok: true, repos: Object.fromEntries(projects.slugs.map((slug, at) => [slug, ofProject(slug, at)])) };
}

/** The project an issue of a list for all of them is in: “group/shop#12” without its number. */
const projectIn = (issue: unknown): string => str(dig(issue, 'references', 'full')).replace(/#\d+$/, '');

/** The path each project has now, by the one its remote says, with when that was asked. */
const paths = new Map<string, { path: string; at: number }>();
const PATHS_MS = 60 * 60_000;

/**
 * Where a project is now, asked when the list has nothing of it: one that was renamed is there under its new path, which
 * GitLab gives for the old one too. A failure says why nothing can be told of it.
 */
async function pathNow(host: string, slug: string): Promise<string | GlabError> {
  const key = `${host}/${slug}`.toLowerCase();
  const known = paths.get(key);
  if (known && Math.abs(Date.now() - known.at) < PATHS_MS) return known.path;
  const answer = await restGet({ host }, projectEndpoint({ host, path: slug }));
  if ('error' in answer) return answer.code === 'not-found' ? UNKNOWN : answer;
  const path = str(dig(answer.json, 'path_with_namespace')) || slug;
  paths.set(key, { path, at: Date.now() });
  return path;
}

export async function gitlabIssuesForMe({ host, slugs }: ManyProjects): Promise<MineAnswer<MineIssue> | GlabError> {
  const answer = await restGet({ host }, `issues?scope=assigned_to_me&state=opened&per_page=${MOST_ISSUES}`);
  if ('error' in answer) return answer;
  const all = (isList(answer.json) ? answer.json : []).map((issue) => {
    const { number, title, labels, comments, createdAt } = rowOf(host, issue);
    return { in: projectIn(issue), item: { number, title, labels: labels.map(({ name }) => name), comments, createdAt } };
  });
  const isCut = answer.nextPage !== null;
  const found = await mapLimit(slugs, AT_ONCE, async (slug): Promise<[string, MineAnswer<MineIssue>['repos'][string]]> => {
    const items = within(slug, all);
    if (items.length) return [slug, { items, isCut }];
    const path = await pathNow(host, slug);
    return [slug, typeof path === 'string' ? { items: within(path, all), isCut } : path];
  });
  return { ok: true, repos: Object.fromEntries(found) };
}
