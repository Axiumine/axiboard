// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Why GitHub or GitLab could not be read, in words for a card: gh and glab say it in their own, or with an address and the
// name of a function. The program is missing, nobody is signed in, the network is down, the limit of requests is used up
// (github-limit.ts says until when): four different things to do.
import { SourceError } from './reading';

export type Forge = 'github' | 'gitlab';

const PROGRAMS: Readonly<Record<Forge, { name: string; program: string }>> = {
  github: { name: 'GitHub', program: 'The GitHub CLI (gh)' },
  gitlab: { name: 'GitLab', program: 'The GitLab CLI (glab)' },
};

/** As the network of gh and glab says it, both in Go. */
const NO_NETWORK = /error connecting to|could not be reached|no such host|dial tcp|network is unreachable|no route to host|connection (?:refused|reset)|i\/o timeout|TLS handshake|EAI_AGAIN|check your internet connection/i;
const NO_ANSWER = /did not answer within|timed? ?out/i;

/** The same error, or one that says it in plain words. */
export function plainFailure(service: Forge, error: unknown): unknown {
  if (!(error instanceof SourceError) || error.resetAt !== null) return error;
  const { name } = PROGRAMS[service];
  if (error.code === 'network' || NO_NETWORK.test(error.message)) return new SourceError(`${name} cannot be reached: is this computer online?`, { code: 'network' });
  // The time of the whole read says how long it was (time-limit.ts).
  return error.code !== null && NO_ANSWER.test(error.message) ? new SourceError(`${name} took too long to answer.`, { code: error.code }) : error;
}

/** What to say of a service there is nothing to ask with: null when its program is there, and only the login is missing. */
export const missingProgram = (service: Forge, code: string | null | undefined): string | null =>
  (code === 'gh-missing' || code === 'glab-missing' ? `${PROGRAMS[service].program} is not installed on this computer.` : null);
