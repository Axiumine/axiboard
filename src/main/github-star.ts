// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether the GitHub account in use has starred Axiboard's repository, for the box that asks for a star.
//
// gh asks with its own login (pull-requests.ts). When it has none, the login Git keeps for github.com is tried: its
// token goes to that one gh call, in the environment, and is neither kept nor logged. It is only read: the star is the
// user's to give, on GitHub. A login that is an SSH key alone cannot be asked about: no account.

import cp from 'child_process';
import os from 'os';
import { REPOSITORY, type GithubStar } from '../common/repository';
import * as pr from './pull-requests';

const QUERY = 'query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { viewerHasStarred } }';
const ANSWER_TIMEOUT_MS = 10_000;
const CREDENTIAL_TIMEOUT_MS = 5_000;

/** The token Git keeps for github.com, or null. Nobody is asked for one: no terminal prompt, no window. */
export function gitToken(env: NodeJS.ProcessEnv = pr.ghEnv()): Promise<string | null> {
  return new Promise((resolve) => {
    const child = cp.execFile(
      // eslint-disable-next-line sonarjs/no-os-command-from-path -- the user's own Git, as everywhere in the app (git.ts)
      'git',
      ['credential', 'fill'],
      {
        cwd: os.tmpdir(),
        timeout: CREDENTIAL_TIMEOUT_MS,
        env: { ...env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '', SSH_ASKPASS: '' },
      },
      (err, stdout) => {
        resolve((!err && /^password=(.+)$/m.exec(stdout)?.[1]) || null);
      },
    );
    child.stdin?.on('error', () => {
      /* Git is missing or gone: the callback says so */
    });
    child.stdin?.end('protocol=https\nhost=github.com\n\n');
  });
}

async function ask(env?: Record<string, string>): Promise<GithubStar | 'gh-auth'> {
  const answer = await pr.graphql<{ repository: { viewerHasStarred: boolean } }>({ host: 'github.com' }, QUERY, { ...REPOSITORY }, ANSWER_TIMEOUT_MS, env ? { env } : {});
  if (answer.ok) return answer.data.repository.viewerHasStarred ? 'starred' : 'not-starred';
  if (answer.code === 'gh-auth') return 'gh-auth';
  return answer.code === 'gh-missing' ? 'no-account' : 'error';
}

export async function githubStar(token: () => Promise<string | null> = gitToken): Promise<GithubStar> {
  let star = await ask();
  if (star === 'gh-auth') {
    const kept = await token();
    if (kept) star = await ask({ GH_TOKEN: kept });
  }
  return star === 'gh-auth' ? 'no-account' : star;
}
