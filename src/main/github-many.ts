// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One question to GitHub about several repositories of one host, so that a project with many of them asks once and not
// once for each. One that GitHub does not know, or that the account cannot see, fails by itself: the others answer.
import { dig, isObject, rows, str, type Node } from './gql-read';
import * as pr from './pull-requests';

/** `slugs` are `owner/name`, as their remotes say. */
export interface ManyRepos {
  host: string;
  slugs: readonly string[];
}

export interface ManyQuestion {
  /** What to read of each repository. */
  fields: string;
  /** What to read once for all of them, with the variables it takes, as a query declares them. */
  once?: { body: string; declares: string; variables: Record<string, unknown> };
}

export type RepoAnswer = { ok: true; node: Node } | pr.ErrorResult;

export type ManyAnswer = { ok: true; data: Node; repos: Map<string, RepoAnswer> } | pr.ErrorResult;

const aliasOf = (at: number): string => `r${at}`;

function queryOf(slugs: readonly string[], { fields, once }: ManyQuestion): { query: string; variables: Record<string, unknown> } {
  const variables: Record<string, unknown> = { ...once?.variables };
  const declares = once ? [once.declares] : [];
  const parts = slugs.map((slug, at) => {
    const alias = aliasOf(at);
    const [owner = '', name = ''] = slug.split('/');
    Object.assign(variables, { [`${alias}o`]: owner, [`${alias}n`]: name });
    declares.push(`$${alias}o: String!, $${alias}n: String!`);
    return `${alias}: repository(owner: $${alias}o, name: $${alias}n) { ${fields} }`;
  });
  return { query: `query(${declares.join(', ')}) { ${[once?.body ?? '', ...parts].join('\n')} }`, variables };
}

function jsonIn(text: string): Node {
  try {
    const json: unknown = JSON.parse(text);
    return isObject(json) ? json : {};
  } catch {
    return {};
  }
}

/** Never throws: what goes wrong is in the answer, or in that of a repository. */
export async function askMany({ host, slugs }: ManyRepos, question: ManyQuestion): Promise<ManyAnswer> {
  let result: pr.GhResult;
  try {
    // GitHub answers what it can and says what it cannot, where pr.graphql takes any error for a failure of all.
    result = await pr.run(['api', 'graphql', '--hostname', host, '--input', '-'], { input: JSON.stringify(queryOf(slugs, question)), timeoutMs: pr.READ_TIMEOUT_MS });
  } catch (error) {
    return pr.thrownFailure(error);
  }
  const { data, errors } = jsonIn(result.stdout);
  const said = rows(errors).map((error) => ({ alias: str(dig(error, 'path', '0')), message: str(error.message) }));
  const failure = (message: string): pr.ErrorResult => pr.ghFailure({ code: 1, stderr: message }, { host });
  const aliases = new Set(slugs.map((_, at) => aliasOf(at)));
  // One inside a search, such as for a pull request whose checks GitHub could not tell, leaves the rest of the search there.
  const isThere = (alias: string): boolean => isObject(data) && isObject(data[alias]);
  const general = said.filter(({ alias }) => !aliases.has(alias) && !isThere(alias));
  if (general.length) return failure(general.map(({ message }) => message).join('\n'));
  if (!isObject(data)) return pr.ghFailure(result.code === 0 ? { code: 1, stderr: 'gh answered with something that is not GitHub data' } : result, { host });
  const repos = slugs.map((slug, at): [string, RepoAnswer] => {
    const node = data[aliasOf(at)];
    if (isObject(node)) return [slug, { ok: true, node }];
    return [slug, failure(said.find(({ alias }) => alias === aliasOf(at))?.message ?? 'Could not resolve to a Repository')];
  });
  return { ok: true, data, repos: new Map(repos) };
}
