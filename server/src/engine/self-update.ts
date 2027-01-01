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
import { fieldsOf, messageOf } from '../../../src/common/unknown-values';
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
}

export type Run = (file: string, args: readonly string[], env: NodeJS.ProcessEnv) => Promise<Ran>;

const RUN_MS = 10 * 60_000;

export const runProgram: Run = (file, args, env) =>
  new Promise((resolve) => {
    execFile(file, [...args], { env, timeout: RUN_MS, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({ code: error ? 1 : 0, text: `${stdout}\n${stderr}` });
    });
  });

/** The gh of the computer, or the one the package carries, as the Pull Requests view looks for it. */
export function ghOf(env: NodeJS.ProcessEnv, root: string): string | null {
  const lookup = { override: env['AXIBOARD_GH'], finder: findBinary, resourcesPath: path.join(root, 'resources'), exists: fs.existsSync, platform: 'linux' };
  return locateCli('gh', lookup)?.path ?? null;
}

const linesOf = (text: string): string[] => text.split('\n').flatMap((line) => (line.trim() === '' ? [] : [line.trim()]));

const unchecked = (why: string): string => `Build provenance not checked: ${why}.`;

/** Where the releases are: gh is asked there, whatever host it is set to. */
const HOST = new URL(REPOSITORY_URL).host;

/** What gh says of the build provenance of the file; throws when it is there to say it and does not confirm it. */
export async function provenance(file: string, gh: string | null, { run, env }: { run: Run; env: NodeJS.ProcessEnv }): Promise<string> {
  if (gh === null) return unchecked('gh is not installed');
  const quiet = { ...env, GH_HOST: HOST, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' };
  if ((await run(gh, ['auth', 'status', '--hostname', HOST], quiet)).code !== 0) return unchecked('gh is not signed in (gh auth login)');
  const said = await run(gh, ['attestation', 'verify', file, '--repo', `${REPOSITORY.owner}/${REPOSITORY.name}`], quiet);
  if (said.code === 0) return 'Build provenance verified with gh attestation.';
  if (said.text.includes('unknown command')) return unchecked('this gh is too old to verify it');
  throw new Error(`Not installed, gh could not verify its build provenance: ${linesOf(said.text).at(-1) ?? 'it said nothing'}`);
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
  const reason = fieldsOf(cause)['code'];
  return new Error(typeof reason === 'string' ? `${messageOf(error)} ${reason}` : messageOf(error));
}

/** Takes away the folder of a downloaded file. */
export const discard = (file: string): void => fs.rmSync(path.dirname(file), { recursive: true, force: true });

/** Takes away what downloads of more than a day ago left behind, as a program that was killed does. */
function sweep(base: string): void {
  for (const name of fs.readdirSync(base).filter((one) => one.startsWith(PREFIX))) {
    const folder = path.join(base, name);
    if (Date.now() - fs.statSync(folder).mtimeMs > DAY_MS) fs.rmSync(folder, { recursive: true, force: true });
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
