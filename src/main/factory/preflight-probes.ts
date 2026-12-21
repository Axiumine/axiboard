// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// preflight-probes.ts — the two questions of the software factory's preflight that the machine answers: can a commit in a
// folder be signed without a prompt, and which repository is Axiboard's own.
//
// Signing. A job commits in a worktree with no one at the keyboard, so a key that asks for a passphrase ends the job in
// a generic error. `canSign` is true when `commit.gpgsign` is not on. With `gpg.format ssh` it is true when the signing key
// has no passphrase (`ssh-keygen -y -P ''` reads it) or when ssh-agent holds it (`ssh-add -l` lists its fingerprint). With
// gpg it runs a dry-run signature with the pinentry turned off, so a passphrase that is not cached fails. Anything the
// probe cannot tell (no signing key named, a key it cannot read, another format such as x509) answers true: the factory
// does not block a folder on a guess.
//
// Codex. A stage can run on Codex when it is installed, signed in, new enough to have permission profiles (0.177) and the
// computer is a Mac: the sandbox that keeps a judge from reading credentials and a builder inside its worktree was proved
// there only. `codexStatus` says which of these is missing, in words the settings show.
//
// Own repository. Axiboard never merges its own repository alone in this version; `ownRepoOf` reads the repository of the
// app's package.json (its `repository` field, else its `homepage`) as owner/repo.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ProviderStatus } from '../../common/factory/types';
import { fieldsOf } from '../../common/unknown-values';

interface RunOutput {
  code: number;
  stdout: string;
  stderr: string;
}

/** Starts a program and says how it ended; it never rejects. */
type Exec = (file: string, args: string[], opts?: { input?: string }) => Promise<RunOutput>;
type Git = (args: string[], cwd: string) => Promise<RunOutput>;

const PROBE_TIMEOUT_MS = 15_000;
/** The code of a program that did not start (it is missing) or ran out of time. */
const NO_CODE = -1;

/** `execFile` as an `Exec`: resolves with the exit code, never rejects, and feeds `input` to the program's stdin. */
const execProgram: Exec = (file, args, opts = {}) =>
  new Promise((resolve) => {
    const child = execFile(file, args, { timeout: PROBE_TIMEOUT_MS, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err === null) resolve({ code: 0, stdout, stderr });
      else resolve({ code: typeof err.code === 'number' ? err.code : NO_CODE, stdout, stderr: stderr === '' ? err.message : stderr });
    });
    // A program that ends before it reads its input breaks the pipe: unheard, that error would end the main process.
    child.stdin?.on('error', () => {});
    child.stdin?.end(opts.input ?? '');
  });

async function gitConfig(git: Git, folder: string, key: string, type?: 'bool'): Promise<string> {
  const result = await git(['config', ...(type === undefined ? [] : [`--type=${type}`]), '--get', key], folder);
  return result.code === 0 ? result.stdout.trim() : '';
}

/** A signing key path as git reads it: `~/` is the home folder. */
const expandHome = (key: string, home: string): string => (key.startsWith('~/') ? path.join(home, key.slice(2)) : key);

/** Whether ssh-agent lists the key with this fingerprint (or public key text); an agent that is not there lists nothing. */
async function agentHolds(exec: Exec, wanted: string): Promise<boolean> {
  const listed = await exec('ssh-add', ['-l']);
  return listed.code === 0 && wanted !== '' && listed.stdout.includes(wanted);
}

/** An ssh signing key works without a prompt when it has no passphrase, or when the agent has it loaded. */
async function sshCanSign(exec: Exec, key: string): Promise<boolean> {
  if (key === '') return true; // git names its own key (gpg.ssh.defaultKeyCommand): not tried
  if ((await exec('ssh-keygen', ['-y', '-P', '', '-f', key])).code === 0) return true;
  const fingerprint = await exec('ssh-keygen', ['-l', '-f', key]);
  const hash = fingerprint.code === 0 ? fingerprint.stdout.trim().split(/\s+/)[1] : undefined;
  return hash === undefined ? true : agentHolds(exec, hash);
}

/** gpg signs without a prompt when a dry-run signature, with the pinentry off, works. */
async function gpgCanSign(exec: Exec, git: Git, folder: string): Promise<boolean> {
  const program = (await gitConfig(git, folder, 'gpg.program')) || 'gpg';
  const key = await gitConfig(git, folder, 'user.signingkey');
  const args = ['--batch', '--no-tty', '--pinentry-mode', 'error', '--dry-run', ...(key === '' ? [] : ['-u', key]), '--sign'];
  return (await exec(program, args, { input: 'probe' })).code === 0;
}

/** The `canSign` of the preflight: see the header for what it tries. */
function createSigningProbe(deps: { git: Git; home: string; exec?: Exec }): (folder: string) => Promise<boolean> {
  const exec = deps.exec ?? execProgram;
  return async (folder) => {
    if ((await gitConfig(deps.git, folder, 'commit.gpgsign', 'bool')) !== 'true') return true;
    const format = (await gitConfig(deps.git, folder, 'gpg.format')) || 'openpgp';
    if (format === 'ssh') return sshCanSign(exec, expandHome(await gitConfig(deps.git, folder, 'user.signingkey'), deps.home));
    return format === 'openpgp' ? gpgCanSign(exec, deps.git, folder) : true;
  };
}

/** The ways a GitHub repository is written before `owner/repo`: `github:`, an https, git+https or ssh URL, or the scp form. */
const GITHUB_PREFIXES: readonly RegExp[] = [
  /^github:/,
  /^(?:git\+)?https?:\/\/github\.com\//,
  /^https?:\/\/[\w.-]+@github\.com\//,
  /^ssh:\/\/git@github\.com\//,
  /^git@github\.com:/,
];
const OWNER_AND_REPO = /^([\w.-]+)\/([\w.-]+)$/;

/** owner/repo from a repository value of package.json: `owner/repo`, `github:owner/repo` or a GitHub URL; null for anything else. */
function ownerRepo(value: unknown): string | null {
  const text = typeof value === 'string' ? value : fieldsOf(value).url;
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  const prefix = GITHUB_PREFIXES.find((known) => known.test(trimmed));
  const found = OWNER_AND_REPO.exec((prefix ? trimmed.replace(prefix, '') : trimmed).replace(/\/$/, '').replace(/\.git$/, ''));
  return found ? `${found[1]}/${found[2]}` : null;
}

/** owner/repo of the app that package.json (as text) describes: its `repository`, else its `homepage`; null when neither names one. */
function repoFromPackage(text: string): string | null {
  try {
    const pkg = JSON.parse(text) as { repository?: unknown; homepage?: unknown } | null;
    return ownerRepo(pkg?.repository) ?? ownerRepo(pkg?.homepage);
  } catch {
    return null;
  }
}

/** owner/repo of the app whose package.json is in `appRoot`; null when it cannot be read. */
function ownRepoOf(appRoot: string, readText: (file: string) => string = (file) => fs.readFileSync(file, 'utf8')): string | null {
  try {
    return repoFromPackage(readText(path.join(appRoot, 'package.json')));
  } catch {
    return null;
  }
}

/** The oldest Codex with the permission profiles the factory's judges and builders run in. */
const CODEX_MIN_VERSION = [0, 177, 0] as const;
const CODEX_MIN_TEXT = '0.177';

/** The version a program printed (`codex-cli 0.177.4`), as numbers; null when there is none. */
function versionNumbers(text: string): number[] | null {
  const found = /(\d{1,9})\.(\d{1,9})\.(\d{1,9})/.exec(text);
  return found === null ? null : [Number(found[1]), Number(found[2]), Number(found[3])];
}

/** Whether `version` is `min` or newer. */
function atLeast(version: readonly number[], min: readonly number[]): boolean {
  const [major = 0, minor = 0, patch = 0] = version;
  const [wantMajor = 0, wantMinor = 0, wantPatch = 0] = min;
  if (major !== wantMajor) return major > wantMajor;
  return minor !== wantMinor ? minor > wantMinor : patch >= wantPatch;
}

/** What is missing for Codex to run stages here (in words), or null when nothing is. */
function codexMissing(found: { version: number[]; auth: 'chatgpt' | 'apikey' | null; platform: string }): string | null {
  if (found.platform !== 'darwin') return 'Codex runs stages on macOS only for now: its sandbox is not tried elsewhere.';
  if (!atLeast(found.version, CODEX_MIN_VERSION)) return `Codex ${found.version.join('.')} is older than ${CODEX_MIN_TEXT}: update it (it needs permission profiles).`;
  return found.auth === null ? 'Codex is not signed in: run codex login.' : null;
}

/** What this computer has of Codex (ProviderStatus['codex']); the program is asked its version, the login is read from the files of Codex. */
async function codexStatus(deps: { find: () => string | null; exec?: Exec; authMode: () => 'chatgpt' | 'apikey' | null; platform: string }): Promise<ProviderStatus['codex']> {
  const binary = deps.find();
  const none = { available: false, version: null, auth: null, supported: false } as const;
  if (binary === null) return { ...none, why: 'Codex is not installed.' };
  const answer = await (deps.exec ?? execProgram)(binary, ['--version']);
  const version = answer.code === 0 ? versionNumbers(answer.stdout) : null;
  if (version === null) return { ...none, why: 'Codex did not tell its version.' };
  const auth = deps.authMode();
  const why = codexMissing({ version, auth, platform: deps.platform });
  return { available: true, version: version.join('.'), auth, supported: why === null, ...(why === null ? {} : { why }) };
}

export { codexStatus, createSigningProbe, execProgram, ownRepoOf, repoFromPackage };
export type { Exec };
