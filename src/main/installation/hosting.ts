// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitHub and GitLab CLIs in the check of the installation: which copy runs, its version, and whether it is signed in.
// Of the sign-in only that is read: what gh and glab print has accounts and hosts, and none of it leaves this file.
import type { InstallationFinding } from '../../../shared/src/installation';
import { messageOf } from '../../common/unknown-values';
import { isNetworkFailure } from '../gitlab/glab';
import type { HostsResult } from '../gitlab/hosts';
import type { CliLocation } from '../locate-cli';
import type { Computer } from './commands';
import { signInCommand, withInstall } from './commands';
import type { PartCheck } from './service';
import { LATE, versionIn } from './versions';

/** One run of a CLI, whatever its exit code. */
type RunCli = (args: string[], options: { timeoutMs: number }) => Promise<{ code: number | null; stdout: string; stderr: string }>;

export interface HostingDeps {
  computer: Computer;
  locateGh: () => CliLocation | null;
  runGh: RunCli;
  locateGlab: () => CliLocation | null;
  runGlab: RunCli;
  glabHosts: (options: { timeoutMs: number }) => Promise<HostsResult>;
}

/** For each of the two questions, so that both end before the check does (service.ts). */
const LIMIT_MS = 10_000;

/** What pull-requests.ts and gitlab/glab.ts say of a run they ended themselves. */
const isLate = (err: unknown): boolean => messageOf(err).includes('did not answer within');

/** `unknown`: the CLI or its site did not answer, which says nothing of the login. */
type SignIn = 'yes' | 'never' | 'refused' | 'unknown';

interface Cli {
  name: 'gh' | 'glab';
  locate: () => CliLocation | null;
  run: RunCli;
  signIn: () => Promise<SignIn>;
  /** What of Axiboard needs it. */
  use: string;
  /** How it counts that nobody ever signed in: GitLab's is for who has projects there. */
  withoutSignIn: 'fix' | 'optional';
}

/** `gh auth status` fails when any of the accounts does: one that works is enough. */
async function ghSignIn(run: RunCli): Promise<SignIn> {
  const { code, stdout, stderr } = await run(['auth', 'status'], { timeoutMs: LIMIT_MS });
  const said = `${stdout}\n${stderr}`;
  if (code === 0 || /\bLogged in to\b/.test(said)) return 'yes';
  if (/not logged in ?to any/i.test(said)) return 'never';
  return /timeout trying to log in/i.test(said) ? 'unknown' : 'refused';
}

async function glabSignIn(glabHosts: HostingDeps['glabHosts']): Promise<SignIn> {
  const answer = await glabHosts({ timeoutMs: LIMIT_MS });
  if (!('hosts' in answer)) return 'unknown';
  if (answer.hosts.some((host) => host.signedIn)) return 'yes';
  const withToken = answer.hosts.filter((host) => host.tokenSource !== null);
  if (withToken.length === 0) return 'never';
  return withToken.every((host) => isNetworkFailure(host.error ?? '')) ? 'unknown' : 'refused';
}

/** The sign-in of a copy that works. */
async function signInOf({ name, signIn, use, withoutSignIn }: Cli, copy: CliLocation, computer: Computer): Promise<Pick<InstallationFinding, 'state' | 'text' | 'command'>> {
  const signedIn = await signIn().catch(() => 'unknown' as const);
  if (signedIn === 'yes') return { state: 'ok', text: 'Signed in.' };
  if (signedIn === 'unknown') return { state: 'unknown', text: 'The sign-in could not be checked: the site may be out of reach now.' };
  const command = signInCommand(name, { path: copy.path, isBundled: copy.source === 'bundled' }, computer);
  if (signedIn === 'never') return { state: withoutSignIn, text: `Not signed in. ${use} need it.`, command };
  return { state: 'fix', text: 'The sign-in does not work: it is over, or the site cannot be reached now.', command };
}

async function checkCli(cli: Cli, computer: Computer): Promise<InstallationFinding> {
  const { name, locate, run, use } = cli;
  const copy = locate();
  if (copy === null) return withInstall({ state: 'optional', text: `Not installed. ${use} need it.` }, name, computer);
  const source = copy.source === 'bundled' ? 'app' : 'installed';
  const answer = await run(['--version'], { timeoutMs: LIMIT_MS }).catch((err: unknown) => ({ code: null, stdout: '', isLate: isLate(err) }));
  if ('isLate' in answer && answer.isLate) return { ...LATE, source };
  const version = answer.code === 0 ? versionIn(answer.stdout) : undefined;
  if (version === undefined) return withInstall({ state: 'fix', source, text: 'It is on this computer, but it does not start. Installing it again may repair it.' }, name, computer);
  return { version, source, ...(await signInOf(cli, copy, computer)) };
}

export function hostingParts(deps: HostingDeps): PartCheck[] {
  const gh: Cli = {
    name: 'gh',
    locate: deps.locateGh,
    run: deps.runGh,
    signIn: () => ghSignIn(deps.runGh),
    use: 'Pull requests, issues, Actions and the software factory',
    withoutSignIn: 'fix',
  };
  const glab: Cli = {
    name: 'glab',
    locate: deps.locateGlab,
    run: deps.runGlab,
    signIn: () => glabSignIn(deps.glabHosts),
    use: 'Projects on GitLab',
    withoutSignIn: 'optional',
  };
  return [
    { id: 'gh', label: 'GitHub CLI (gh)', check: () => checkCli(gh, deps.computer) },
    { id: 'glab', label: 'GitLab CLI (glab)', check: () => checkCli(glab, deps.computer) },
  ];
}
