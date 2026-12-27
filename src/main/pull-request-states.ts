// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the pull requests of the sessions are now, asked of GitHub: one request
// for each repository, once a minute for the open ones of the sessions at work
// today and every quarter of an hour for the others. One that is merged is not
// asked again. While GitHub does not answer, what it last said stays, with its
// time, and the repository is asked less and less often.
import type { graphql, PullRequestNode } from './pull-requests';
import { isGitHubHost } from './pull-requests';
import type { PullRequestPlace, PullRequestReading, PullRequestToRead, SessionPullRequests } from './session-pull-requests';
import { pullRequestAt } from './session-pull-requests';

const MINUTE = 60_000;
export const LOOK_EVERY_MS = MINUTE;
const OTHERS_EVERY_MS = 15 * MINUTE;
/** A session that did something this recently is followed closely. */
const RECENT_MS = 24 * 60 * MINUTE;
/** A look a moment early counts as on time. */
const SLACK_MS = 5000;
const WAIT_MS = 5 * MINUTE;
const LONGEST_WAIT_MS = 60 * MINUTE;
/** Pull requests in one request. */
export const PER_REQUEST = 40;

const FIELDS = 'number title url state isDraft reviewDecision commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }';
const NOT_AN_ADDRESS = 'Paste the address of a pull request on GitHub, such as https://github.com/owner/repo/pull/12.';
const GONE: PullRequestReading = { state: 'GONE', title: '', isDraft: false, review: null, checks: null };

type Answer = Partial<Record<string, PullRequestNode | null>>;

export interface PullRequestStatesDeps {
  links: Pick<SessionPullRequests, 'toRead' | 'save' | 'link'>;
  graphql: typeof graphql;
  /** What is kept of some of them is not what it was. */
  changed: () => void;
  now?: () => number;
}

function queryFor(places: readonly PullRequestPlace[]): { query: string; variables: Record<string, unknown> } {
  const names = places.map((place, i) => ({ name: `p${i}`, variable: `n${i}`, number: place.number }));
  const declared = ['$owner: String!', '$repo: String!', ...names.map(({ variable }) => `$${variable}: Int!`)].join(', ');
  const asked = names.map(({ name, variable }) => `${name}: pullRequest(number: $${variable}) { ${FIELDS} }`).join('\n    ');
  return {
    query: `query(${declared}) {\n  repository(owner: $owner, name: $repo) {\n    nameWithOwner\n    ${asked}\n  }\n}`,
    variables: Object.fromEntries(names.map(({ variable, number }) => [variable, number])),
  };
}

const checksOf = ({ commits }: PullRequestNode): string | null => commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ?? null;

function readingOf(node: PullRequestNode): PullRequestReading {
  const { state, title, isDraft, reviewDecision } = node;
  return {
    state: state === 'OPEN' || state === 'MERGED' ? state : 'CLOSED',
    title: title ?? '',
    isDraft: !!isDraft,
    review: reviewDecision ?? null,
    checks: checksOf(node),
  };
}

const partsOf = <T>(list: readonly T[]): T[][] => Array.from({ length: Math.ceil(list.length / PER_REQUEST) }, (_, i) => list.slice(i * PER_REQUEST, (i + 1) * PER_REQUEST));
const repositoryOf = ({ host, owner, repo }: PullRequestPlace): string => `${host}/${owner}/${repo}`;

export class PullRequestStates {
  readonly #deps: PullRequestStatesDeps;
  readonly #now: () => number;
  /** The repositories that did not answer: when to ask again, and how long the wait was. */
  readonly #waits = new Map<string, { until: number; ms: number }>();
  #looking: Promise<void> | null = null;
  #hasLooked = false;

  constructor(deps: PullRequestStatesDeps) {
    this.#deps = deps;
    this.#now = deps.now ?? Date.now;
  }

  /** Asks for those whose time has come. Asked again meanwhile, it is the same look. */
  look(): Promise<void> {
    this.#looking ??= this.#lookNow().finally(() => {
      this.#looking = null;
    });
    return this.#looking;
  }

  /** Links a session to the pull request at an address the user gave, once GitHub knows it. */
  async link(sessionId: string, address: string): Promise<{ ok: true } | { error: string }> {
    const place = pullRequestAt(address);
    if (!place || !isGitHubHost(place.host)) return { error: NOT_AN_ADDRESS };
    const { answer, error } = await this.#ask(repositoryOf(place), [place]);
    const node = answer?.p0;
    if (!node) return { error: error ?? 'GitHub did not answer.' };
    // The address as GitHub writes it: one that was renamed has another.
    const url = pullRequestAt(node.url ?? '')?.url ?? place.url;
    this.#deps.links.save(url, readingOf(node), this.#now());
    this.#deps.links.link(sessionId, url);
    this.#deps.changed();
    return { ok: true };
  }

  async #lookNow(): Promise<void> {
    let isRead = false;
    for (const [name, places] of this.#due()) {
      if ((this.#waits.get(name)?.until ?? 0) > this.#now()) continue;
      for (const part of partsOf(places)) isRead = (await this.#read(name, part)) || isRead;
    }
    if (isRead) this.#deps.changed();
  }

  /** Those to ask about now, by repository. */
  #due(): Map<string, PullRequestToRead[]> {
    // One that was closed may be open again: asked about once, as the app starts.
    const isFirst = !this.#hasLooked;
    this.#hasLooked = true;
    const byRepository = new Map<string, PullRequestToRead[]>();
    for (const one of this.#deps.links.toRead({ withClosed: isFirst })) {
      if (isFirst || this.#isDue(one)) byRepository.set(repositoryOf(one), [...(byRepository.get(repositoryOf(one)) ?? []), one]);
    }
    return byRepository;
  }

  #isDue({ readAt, activeAt }: PullRequestToRead): boolean {
    if (readAt === null) return true;
    const now = this.#now();
    return now - readAt >= (now - activeAt < RECENT_MS ? LOOK_EVERY_MS : OTHERS_EVERY_MS) - SLACK_MS;
  }

  /** Asks for some of a repository. Whether something was read. */
  async #read(name: string, places: readonly PullRequestPlace[]): Promise<boolean> {
    const { answer, isUnknown } = await this.#ask(name, places);
    if (answer) {
      this.#waits.delete(name);
      for (const [i, { url }] of places.entries()) this.#save(url, answer[`p${i}`]);
    } else if (!isUnknown) {
      this.#wait(name);
      return false;
    } else if (places.length === 1 || (await this.#ask(name, [])).isUnknown) {
      for (const { url } of places) this.#save(url, null);
    } else {
      // One that GitHub does not know fails the whole request: each is asked for on its own.
      for (const place of places) await this.#read(name, [place]);
    }
    return true;
  }

  #save(url: string, node: PullRequestNode | null | undefined): void {
    this.#deps.links.save(url, node ? readingOf(node) : GONE, this.#now());
  }

  #wait(name: string): void {
    const ms = Math.min((this.#waits.get(name)?.ms ?? WAIT_MS / 2) * 2, LONGEST_WAIT_MS);
    this.#waits.set(name, { until: this.#now() + ms, ms });
  }

  /** `places` of the repository; none asks for the repository alone. */
  async #ask(repository: string, places: readonly PullRequestPlace[]): Promise<{ answer?: Answer; error?: string; isUnknown?: boolean }> {
    const host = repository.slice(0, repository.indexOf('/'));
    const [, owner, repo] = repository.split('/');
    const { query, variables } = queryFor(places);
    const result = await this.#deps.graphql<{ repository: Answer }>({ host }, query, { owner, repo, ...variables });
    return 'data' in result ? { answer: result.data.repository } : { error: result.error, isUnknown: result.code === 'not-found' };
  }
}
