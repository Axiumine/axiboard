// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The new version of a copy that install-server.sh installed, put in place from inside the program. The archive of the
// release and its SHA-256 go into a folder of their own and are checked, with the build provenance where gh can say it;
// then the installer of the running version unpacks it beside and switches to it in one step. Until that last step nothing
// of what runs is touched: a download that breaks and a disk that is full leave all as it was.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { REPOSITORY, REPOSITORY_URL } from '../../../src/common/repository';
import { codeOf, fieldsOf, messageOf } from '../../../src/common/unknown-values';
import { findBinary } from '../../../src/main/find-binary';
import { locateCli } from '../../../src/main/locate-cli';
import { installKind, installerOf } from './updates';

export interface Installed {
  /** ~/.local/share/axiboard-server */
  readonly base: string;
  /** The folder of the version that runs. */
  readonly root: string;
}

/** The install of the version that runs, when install-server.sh made it and may replace it: never as root. */
export function installedByScript(env: NodeJS.ProcessEnv, home: string, uid: number): Installed | null {
  const root = env['AXIBOARD_SERVER_ROOT'];
  if (installKind(env) !== 'archive' || uid === 0 || !root) return null;
  const base = path.join(home, '.local', 'share', 'axiboard-server');
  // A copy unpacked by hand elsewhere: the installer would put the new version somewhere else.
  const there = fs.existsSync(installerOf(root)) && fs.existsSync(base) && fs.realpathSync(path.dirname(root)) === fs.realpathSync(base);
  return there ? { base, root } : null;
}

/** Whether `version` is installed already and is the one that would start. */
export function isCurrent(base: string, version: string): boolean {
  try {
    return fs.readlinkSync(path.join(base, 'current')) === version;
  } catch {
    return false;
  }
}

interface Ran {
  readonly code: number;
  /** What it wrote, on both its outputs. */
  readonly text: string;
  /** Stopped because it took too long. */
  readonly late?: boolean;
}

export type Run = (file: string, args: readonly string[], env: NodeJS.ProcessEnv) => Promise<Ran>;

const RUN_MS = 10 * 60_000;

export const runProgram = (file: string, args: readonly string[], env: NodeJS.ProcessEnv, within = RUN_MS): Promise<Ran> =>
  new Promise((resolve) => {
    execFile(file, [...args], { env, timeout: within, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({ code: error ? 1 : 0, text: `${stdout}\n${stderr}`, late: error?.killed === true });
    });
  });

/** The gh of the computer, or the one the package carries, as the Pull Requests view looks for it. */
export function ghOf(env: NodeJS.ProcessEnv, root: string): string | null {
  const lookup = { override: env['AXIBOARD_GH'], finder: findBinary, resourcesPath: path.join(root, 'resources'), exists: fs.existsSync, platform: 'linux' };
  return locateCli('gh', lookup)?.path ?? null;
}

const linesOf = (text: string): string[] => text.split('\n').flatMap((line) => (line.trim() === '' ? [] : [line.trim()]));

/** What is said of the build provenance of a download; with `ask`, the install takes a yes of its own. */
interface Provenance {
  readonly said: string;
  readonly ask?: string;
}

const unchecked = (why: string): Provenance => ({ said: `Build provenance not checked: ${why}.` });

const NOT_SIGNED_IN = 'gh is not signed in (gh auth login)';
const TOO_OLD = 'this gh is too old to verify it';
/** What gh writes when GitHub takes its token no more. */
const REFUSED_LOGIN = /HTTP 401|Bad credentials|gh auth login/i;
/** What it writes when it got no answer to judge by: the network, or a service that is down or full. */
const NO_ANSWER = ['error connecting to ', 'dial tcp', 'read tcp', 'write tcp', 'i/o timeout', 'TLS handshake', 'deadline exceeded', 'connection reset', 'connection refused', 'connection lost', 'no such host', 'network is unreachable', '": EOF', 'unexpected EOF', 'rate limit', 'HTTP 429', 'HTTP 5'];

/** Where the releases are: gh is asked there, whatever host it is set to. */
const HOST = new URL(REPOSITORY_URL).host;

/**
 * gh's environment for a question about github.com. With GH_HOST set, gh 2.108 answers that it is logged in with no token
 * at all, so it is left out; and a token given with another host is that host's.
 */
function forGithub(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const elsewhere = (env['GH_HOST'] || HOST) !== HOST;
  const theirs = new Set(elsewhere ? ['GH_HOST', 'GH_TOKEN', 'GITHUB_TOKEN'] : ['GH_HOST']);
  const kept = Object.fromEntries(Object.entries(env).filter(([name]) => !theirs.has(name)));
  return { ...kept, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' };
}

/** What `gh attestation verify` came to; throws when it says no. */
function verdict({ code, text, late }: Ran): Provenance {
  if (code === 0) return { said: 'Build provenance verified with gh attestation.' };
  if (text.includes('unknown command')) return unchecked(TOO_OLD);
  if (REFUSED_LOGIN.test(text)) return unchecked(NOT_SIGNED_IN);
  // One stopped for taking too long has judged nothing, as one with no answer.
  if (late || NO_ANSWER.some((sign) => text.includes(sign))) {
    const ask = "gh could not reach GitHub to check the build provenance of this download. Its SHA-256 is the release's. Install it all the same?";
    return { ...unchecked('gh could not reach GitHub'), ask };
  }
  throw new Error(`Not installed, gh could not verify its build provenance: ${linesOf(text).at(-1) ?? 'it said nothing'}`);
}

/** What gh says of the build provenance of the file; throws when it is there to say it and does not confirm it. */
export async function provenance(file: string, gh: string | null, { run, env }: { run: Run; env: NodeJS.ProcessEnv }): Promise<Provenance> {
  if (gh === null) return unchecked('gh is not installed');
  const own = forGithub(env);
  // The token it would use, read on this computer: `gh auth status` asks GitHub, and a network that fails is no sign-out.
  const login = await run(gh, ['auth', 'token', '--hostname', HOST], own);
  if (login.code !== 0) return unchecked(login.text.includes('unknown command') ? TOO_OLD : NOT_SIGNED_IN);
  return verdict(await run(gh, ['attestation', 'verify', file, '--repo', `${REPOSITORY.owner}/${REPOSITORY.name}`], { ...own, GH_HOST: HOST }));
}

/** How long a server may say nothing before a download is given up. */
export const STALL_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const PREFIX = '.download-';

interface Net {
  readonly fetch: typeof fetch;
  readonly stallMs: number;
}

/** An answer's body as it comes, whatever the types of the streams say of its pieces. */
interface Streamed {
  readonly body: AsyncIterable<Uint8Array, unknown, unknown> | null;
}

const bodyOf = ({ body }: Streamed): Streamed['body'] => body;

/** Reads the file at `url` piece by piece. */
async function receive(url: string, net: Net, each: (piece: Uint8Array, total: number) => Promise<void>): Promise<void> {
  const stalled = new AbortController();
  const timer = setTimeout(() => stalled.abort(new Error('ETIMEDOUT')), net.stallMs);
  try {
    const answer = await net.fetch(url, { headers: { 'User-Agent': 'axiboard-server' }, signal: stalled.signal });
    const body = bodyOf(answer);
    if (!answer.ok || !body) throw new Error(`The release does not give ${path.basename(url)} (${answer.status}).`);
    const total = Number(answer.headers.get('content-length'));
    for await (const piece of body) {
      timer.refresh();
      await each(piece, total);
    }
  } finally {
    clearTimeout(timer);
    stalled.abort();
  }
}

/** The SHA-256 the release gives for a file, as sha256sum writes it. */
async function sumOf(url: string, net: Net): Promise<string> {
  const pieces: Uint8Array[] = [];
  await receive(url, net, (piece) => {
    pieces.push(piece);
    return Promise.resolve();
  });
  const sum = Buffer.concat(pieces).toString('utf8').split(' ', 1).join('');
  if (!/^[0-9a-f]{64}$/.test(sum)) throw new Error(`The release does not give the SHA-256 in ${path.basename(url)}.`);
  return sum;
}

/** Writes the file at `url` and answers its SHA-256; says each whole percent once. */
async function save(url: string, file: string, net: Net, progress: (percent: number) => void): Promise<string> {
  const hash = createHash('sha256');
  const handle = await fs.promises.open(file, 'w');
  let got = 0;
  let said = 0;
  try {
    await receive(url, net, async (piece, total) => {
      hash.update(piece);
      await handle.writeFile(piece);
      got += piece.byteLength;
      const percent = total > 0 ? Math.floor((got / total) * 100) : 0;
      if (percent === said) return;
      said = percent;
      progress(percent);
    });
  } finally {
    await handle.close();
  }
  return hash.digest('hex');
}

/** Why a download failed, in words; a network that fails keeps its code, which the updater knows. */
function downloadError(error: unknown): Error {
  const { code, cause } = fieldsOf(error);
  if (code === 'ENOSPC' || code === 'EDQUOT') return new Error('There is no room for the download: nothing was changed.');
  // The answer broke off on its way: fetch says no more than "terminated".
  if (messageOf(error) === 'terminated') return new Error('The download was cut short: nothing was changed.');
  const reason = fieldsOf(cause)['code'];
  if (typeof reason !== 'string') return new Error(messageOf(error));
  // The codes of Node's own fetch are nothing the updater knows.
  return new Error(reason.startsWith('UND_ERR') ? 'GitHub did not answer.' : `${messageOf(error)} ${reason}`);
}

/** Takes away the folder of a downloaded file. */
export const discard = (file: string): void => fs.rmSync(path.dirname(file), { recursive: true, force: true });

/** The folder install-server.sh unpacks in: `.new-<its process>-XXXXXX`, with no process from an older installer. */
const STAGING = '.new-';
const STAGED_BY = /^\.new-(\d+)-/;

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // There, and another user's.
    return codeOf(error) === 'EPERM';
  }
}

/** Whether a folder of the install is left behind: its installer is gone, or it is of more than a day ago. */
function isLeft(name: string, folder: string): boolean {
  if (!name.startsWith(STAGING) && !name.startsWith(PREFIX)) return false;
  const pid = STAGED_BY.exec(name)?.[1];
  if (pid !== undefined && !isRunning(Number(pid))) return true;
  return Date.now() - fs.lstatSync(folder).mtimeMs > DAY_MS;
}

/** Takes away what a program or an installer that was killed left behind. */
function sweep(base: string): void {
  for (const name of fs.readdirSync(base)) {
    const folder = path.join(base, name);
    try {
      if (isLeft(name, folder)) fs.rmSync(folder, { recursive: true, force: true });
    } catch {
      // Another user's (an install run with sudo), or gone meanwhile: the download does not depend on it.
    }
  }
}

interface Wanted {
  readonly version: string;
  readonly arch: string;
  readonly base: string;
}

/** The archive of a release, downloaded beside the installed versions and checked against its SHA-256. */
export async function downloadRelease({ version, arch, base }: Wanted, net: Net, progress: (percent: number) => void): Promise<string> {
  sweep(base);
  const name = `Axiboard-Server-${version}-linux-${arch}.tar.gz`;
  const url = `${REPOSITORY_URL}/releases/download/v${version}/${name}`;
  const file = path.join(fs.mkdtempSync(path.join(base, PREFIX)), name);
  try {
    const sum = await sumOf(`${url}.sha256`, net);
    if ((await save(url, file, net, progress)) !== sum) throw new Error('checksum mismatch: the download is damaged');
    // The installer checks it again.
    fs.writeFileSync(`${file}.sha256`, `${sum}  ${name}\n`);
    return file;
  } catch (error) {
    discard(file);
    throw downloadError(error);
  }
}

function installProblem(text: string): string {
  if (text.includes('No space left') || text.includes('Disk quota exceeded')) return 'There is no room to unpack it: nothing was changed.';
  const lines = linesOf(text);
  const said = lines.findLast((line) => line.startsWith('install-server: ')) ?? lines.at(-1) ?? 'the installer failed';
  return `Not installed: ${said.replace('install-server: ', '')}`;
}

/** Unpacks the downloaded archive beside the running version and switches to it, with that version's installer. */
export async function installRelease(file: string, { root }: Installed, { run, env }: { run: Run; env: NodeJS.ProcessEnv }): Promise<void> {
  // Its messages in English: they are read here.
  const ran = await run('/bin/sh', [installerOf(root), '--from', file], { ...env, LC_ALL: 'C' });
  if (ran.code !== 0) throw new Error(installProblem(ran.text));
}
