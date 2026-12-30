// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Finding codebase-memory-mcp (CBM), the code-graph indexer behind the Node
// Knowledge tab, and getting it when the computer has none.
//
// CBM lets every process that is active at the same time run one build of the
// binary over one cache folder, and refuses the others. The coding agents a
// user runs already have one registered (`~/.claude.json`, Codex's
// config.toml), so the app uses that same binary rather than a copy of its own,
// and never sets CBM_CACHE_DIR. When there is none, the app downloads the
// pinned release (CBM_VERSION), checks its SHA-256 against the release's
// checksums file, and lets that binary install itself where CBM's own
// installer puts it (`install --skip-config`): the new binary moves running
// processes over and swaps the file safely, and writes no agent configuration.
// It does add that folder to the PATH of the user's shell (its startup file; on
// Windows, the user's PATH), as CBM's own installer does: no option leaves that out.
// CBM_VERSION is checked before every release, like HC_VERSION and GH_VERSION.

import childProcess from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as jsonc from 'jsonc-parser';
import { findBinary } from './find-binary';
import { createCbmLocate as createKeptLocate } from './cbm-locate';
import { fieldsOf, isList } from '../common/unknown-values';
import { present } from '../common/present';

// This file stays CommonJS: the tests replace functions of the object it exports.
declare const module: { exports: unknown };

type Version = [number, number, number];
const VERSION_PARTS: (0 | 1 | 2)[] = [0, 1, 2];
type ReadFile = (file: string, encoding: 'utf8') => string;
type ExecFileSyncFn = (file: string, args: string[], options: childProcess.ExecFileSyncOptions) => string | Buffer;
type FetchFn = typeof fetch;
interface RunOptions {
  timeout?: number;
}
type RunFile = (file: string, args: string[], opts?: RunOptions) => Promise<{ stdout: unknown; stderr?: unknown }>;
interface RegisteredServer {
  name: string | undefined;
  command: string;
  args: string[];
}
interface FoundCbm {
  path: string;
  source: string;
  version: string;
  ok: boolean;
}
interface McpServerEntry {
  command?: unknown;
  args?: unknown;
}

const CBM_VERSION = '0.13.0';
// The schemas this code reads (async index jobs, `groups` tables, risk labels),
// and the release that fixed the CVEs of the 0.9-0.10 line.
const MIN_VERSION: Version = [0, 12, 1];
const SERVER_NAME = 'codebase-memory-mcp';
const RELEASES = 'https://github.com/DeusData/codebase-memory-mcp/releases/download';
const LATEST_API = 'https://api.github.com/repos/DeusData/codebase-memory-mcp/releases/latest';
const RELEASE_PAGE = 'https://github.com/DeusData/codebase-memory-mcp/releases';

function exeName(platform: string = process.platform) {
  return platform === 'win32' ? 'codebase-memory-mcp.exe' : 'codebase-memory-mcp';
}

/** Where CBM's own installers put it: ~/.local/bin, or %LOCALAPPDATA%\Programs\codebase-memory-mcp. */
function defaultInstallDir({ home = os.homedir(), platform = process.platform, env = process.env }: { home?: string; platform?: string; env?: NodeJS.ProcessEnv } = {}) {
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    return path.join(local, 'Programs', 'codebase-memory-mcp');
  }
  return path.join(home, '.local', 'bin');
}

function parseVersion(text: unknown): Version | null {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(text || ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function versionAtLeast(version: Version | null | undefined, min: Version = MIN_VERSION) {
  if (!version) return false;
  for (const i of VERSION_PARTS) {
    if (version[i] !== min[i]) return version[i] > min[i];
  }
  return true;
}

/** True when version `a` ('0.12.2') is newer than `b`. */
function isNewerVersion(a: unknown, b: unknown) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return false;
  for (const i of VERSION_PARTS) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i];
  }
  return false;
}

function readVersion(bin: string, exec: ExecFileSyncFn = childProcess.execFileSync) {
  try {
    return parseVersion(exec(bin, ['--version'], { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch {
    return null;
  }
}

/** Claude Code's user config (~/.claude.json, or under CLAUDE_CONFIG_DIR). */
function claudeConfigPath({ env = process.env, home = os.homedir() }: { env?: NodeJS.ProcessEnv; home?: string } = {}) {
  return env.CLAUDE_CONFIG_DIR ? path.join(env.CLAUDE_CONFIG_DIR, '.claude.json') : path.join(home, '.claude.json');
}

/**
 * The CBM server the coding agents have registered: { command, args } from the
 * user-wide mcpServers of Claude Code's config, or null. Read only; a config
 * that cannot be read counts as none.
 */
function registeredServer({ configPath = claudeConfigPath(), readFile = fs.readFileSync }: { configPath?: string; readFile?: ReadFile } = {}): RegisteredServer | null {
  try {
    const config = JSON.parse(readFile(configPath, 'utf8')) as { mcpServers?: Record<string, McpServerEntry | undefined> | null } | null;
    const servers = config && typeof config.mcpServers === 'object' ? config.mcpServers : null;
    if (!servers) return null;
    const name = Object.keys(servers).find((key) => key === SERVER_NAME) || Object.keys(servers).find((key) => typeof servers[key]?.command === 'string' && path.basename(servers[key].command as string).startsWith(SERVER_NAME));
    const server = name ? servers[name] : null;
    if (!server || typeof server.command !== 'string' || !server.command) return null;
    return { name, command: server.command, args: isList(server.args) ? server.args.map(String) : [] };
  } catch {
    return null;
  }
}

/** Codex's user config: $CODEX_HOME/config.toml, or ~/.codex/config.toml. */
function codexConfigPath({ env = process.env, home = os.homedir() }: { env?: NodeJS.ProcessEnv; home?: string } = {}) {
  return path.join(env.CODEX_HOME || path.join(home, '.codex'), 'config.toml');
}

/** Whether Codex has a codebase-memory-mcp server in its config ([mcp_servers.<name>] with CBM's command). */
function codexRegistered({ configPath = codexConfigPath(), readFile = fs.readFileSync }: { configPath?: string; readFile?: ReadFile } = {}) {
  let text: string;
  try {
    text = readFile(configPath, 'utf8');
  } catch {
    return false;
  }
  if (new RegExp(`^\\s*\\[mcp_servers\\.(?:"${SERVER_NAME}"|${SERVER_NAME})]`, 'm').test(text)) return true;
  // Another server name whose command is CBM's binary.
  return /^\s*\[mcp_servers\.[^\]]+][^[]*?^\s*command\s*=\s*"[^"]*codebase-memory-mcp(?:\.exe)?"/m.test(text);
}

/**
 * The files OpenCode reads its configuration from, as its discovery does
 * (2.4.x, core/src/config/discovery.ts): the system's folder, the user's
 * (OPENCODE_CONFIG_DIR, else $XDG_CONFIG_HOME/opencode or ~/.config/opencode),
 * the file OPENCODE_CONFIG names and, with `folder`, opencode.json(c) and
 * .opencode/opencode.json(c) in it and in every folder above it, up to the root.
 * `env` is the app's, which may not be the one OpenCode runs with: with
 * OPENCODE_CONFIG_DIR set, the usual folder is read as well.
 */
function opencodeConfigFiles({ env = process.env, home = os.homedir(), platform = process.platform, folder = null }: { env?: NodeJS.ProcessEnv; home?: string; platform?: string; folder?: string | null } = {}) {
  const inFolder = (dir: string) => [path.join(dir, 'opencode.json'), path.join(dir, 'opencode.jsonc')];
  const absolute = (value: unknown): string | null => (typeof value === 'string' && path.isAbsolute(value) ? value : null);
  const system = platform === 'darwin' ? '/Library/Application Support/opencode' : platform === 'win32' ? path.join(env.ProgramData || 'C:\\ProgramData', 'opencode') : '/etc/opencode';
  const usual = path.join(absolute(env.XDG_CONFIG_HOME) || path.join(home, '.config'), 'opencode');
  const users = [...new Set([absolute(env.OPENCODE_CONFIG_DIR), usual].filter((dir): dir is string => Boolean(dir)))];
  const files = [...inFolder(system), ...users.flatMap((user) => [path.join(user, 'config.json'), ...inFolder(user)])];
  const named = absolute(env.OPENCODE_CONFIG);
  if (named) files.push(named);
  for (let dir: string | null = folder ? path.resolve(folder) : null; dir; dir = path.dirname(dir) === dir ? null : path.dirname(dir)) {
    files.push(...inFolder(dir), ...inFolder(path.join(dir, '.opencode')));
  }
  return files;
}

const CBM_BINARY = new RegExp(`^${SERVER_NAME}(\\.exe)?$`, 'i');

/** Does a command (OpenCode's is a list) run CBM's binary? */
function runsCbm(command: unknown) {
  const words: unknown[] = Array.isArray(command) ? command : typeof command === 'string' ? command.split(/\s+/) : [];
  return words.some((word) => typeof word === 'string' && CBM_BINARY.test(word.replace(/^.*[\\/]/s, '')));
}

/** A configuration's MCP servers, in OpenCode 1.x's form (mcp.<name>) and 2.x's (mcp.servers.<name>). */
function opencodeServers(config: unknown): Array<[string, unknown]> {
  const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
  const mcp = isObject(config) && isObject(config.mcp) ? config.mcp : null;
  if (!mcp) return [];
  return [...Object.entries(isObject(mcp.servers) ? mcp.servers : {}), ...Object.entries(mcp).filter(([name]) => name !== 'servers')];
}

/**
 * Whether OpenCode's configuration has a codebase-memory-mcp server: by its
 * name, or another name whose command is CBM's binary. The user's own (and
 * the system's), and with `folder` also the project's. A server the user
 * turned off counts: Axiboard never turns it on again. Read only; a file
 * that cannot be read or is not JSON (with comments) counts as none.
 */
function opencodeRegistered({ env = process.env, home = os.homedir(), readFile = fs.readFileSync, folder = null, platform = process.platform }: { env?: NodeJS.ProcessEnv; home?: string; readFile?: ReadFile; folder?: string | null; platform?: string } = {}) {
  const texts: Array<string | null> = opencodeConfigFiles({ env, home, platform, folder }).map((file) => {
    try {
      return readFile(file, 'utf8');
    } catch {
      return null;
    }
  });
  if (typeof env.OPENCODE_CONFIG_CONTENT === 'string') texts.push(env.OPENCODE_CONFIG_CONTENT);
  return texts.some((text) => {
    if (typeof text !== 'string') return false;
    const config: unknown = jsonc.parse(text, [], { allowTrailingComma: true });
    return opencodeServers(config).some(([name, server]) => name === SERVER_NAME || runsCbm(fieldsOf(server).command));
  });
}

/** Where a CBM may be, in the order locateCbm takes them. */
function candidatesOf({
  override,
  configured,
  home,
  platform,
  env,
  pathEnv,
  exists,
  registered,
}: {
  override: string | undefined;
  configured: string | null;
  home: string;
  platform: string;
  env: NodeJS.ProcessEnv;
  pathEnv: string;
  exists: (file: fs.PathLike) => boolean;
  registered: () => RegisteredServer | null;
}): Array<{ path: string; source: string }> {
  const exe = exeName(platform);
  const candidates: Array<{ path: string; source: string }> = [];
  if (override) candidates.push({ path: override, source: 'override' });
  if (configured) candidates.push({ path: configured, source: 'settings' });
  const agents = registered();
  if (agents && path.isAbsolute(agents.command)) candidates.push({ path: agents.command, source: 'agents' });
  candidates.push({ path: path.join(defaultInstallDir({ home, platform, env }), exe), source: 'installed' });
  const onPath = findBinary(exe, { pathEnv, exists });
  if (onPath) candidates.push({ path: onPath, source: 'installed' });
  return candidates.filter((candidate, at) => candidates.findIndex((other) => other.path === candidate.path) === at);
}

/** Every CBM this computer has, for choosing which one runs: what locateCbm looks at, each with its version. */
function listCbm({ configured = null, home = os.homedir(), env = process.env }: { configured?: string | null; home?: string; env?: NodeJS.ProcessEnv } = {}): FoundCbm[] {
  const registered = () => registeredServer({ configPath: claudeConfigPath({ env, home }) });
  const candidates = candidatesOf({ override: env.AXIBOARD_CBM, configured, home, platform: process.platform, env, pathEnv: env.PATH || '', exists: fs.existsSync, registered });
  return candidates.flatMap((candidate) => {
    const version = fs.existsSync(candidate.path) ? readVersion(candidate.path) : null;
    return version ? [{ ...candidate, version: version.join('.'), ok: versionAtLeast(version) }] : [];
  });
}

/**
 * The CBM to run, as { path, version, source, ok }: `ok` is false when the one
 * found is older than MIN_VERSION (the tab asks to update it). In order:
 * AXIBOARD_CBM, the path set in the app's settings, the binary the agents
 * have registered, then CBM's install folder, PATH and Homebrew's folders.
 * Null when there is none.
 */
function locateCbm({
  override = process.env.AXIBOARD_CBM,
  configured = null,
  home = os.homedir(),
  platform = process.platform,
  env = process.env,
  pathEnv = process.env.PATH || '',
  exists = fs.existsSync,
  exec = childProcess.execFileSync,
  registered = () => registeredServer({ configPath: claudeConfigPath({ env, home }) }),
}: {
  override?: string;
  configured?: string | null;
  home?: string;
  platform?: string;
  env?: NodeJS.ProcessEnv;
  pathEnv?: string;
  exists?: (file: fs.PathLike) => boolean;
  exec?: ExecFileSyncFn;
  registered?: () => RegisteredServer | null;
} = {}): FoundCbm | null {
  const candidates = candidatesOf({ override, configured, home, platform, env, pathEnv, exists, registered });

  let old: FoundCbm | null = null;
  for (const candidate of candidates) {
    if (!exists(candidate.path)) continue;
    const version = readVersion(candidate.path, exec);
    if (!version) continue;
    const found = { ...candidate, version: version.join('.'), ok: versionAtLeast(version) };
    if (found.ok) return found;
    if (!old) old = found;
  }
  return old;
}

/** locateCbm, answered from what was kept while the files it looks at are the same (cbm-locate.ts). */
function createCbmLocate(options: Omit<Parameters<typeof createKeptLocate>[0], 'locator'> = {}) {
  return createKeptLocate({ locator: { locateCbm, registeredServer, claudeConfigPath }, ...options });
}

// --- Downloading ---

const OS_NAMES: Record<string, string> = { darwin: 'darwin', linux: 'linux', win32: 'windows' };
const ARCH_NAMES: Record<string, string> = { x64: 'amd64', arm64: 'arm64' };

/** The release asset for a platform: codebase-memory-mcp-darwin-arm64.tar.gz, …-linux-amd64-portable.tar.gz, …-windows-amd64.zip. Null when CBM ships none. */
function assetFor(platform: string = process.platform, arch: string = process.arch) {
  const osName = OS_NAMES[platform];
  const archName = ARCH_NAMES[arch];
  if (!osName || !archName) return null;
  const ext = platform === 'win32' ? 'zip' : 'tar.gz';
  // CBM's plain Linux build needs the glibc of the newest systems (2.43 for 0.13.0 on x64); the portable
  // one is linked statically, and is the one CBM's own install.sh takes.
  const build = platform === 'linux' ? '-portable' : '';
  return { name: `codebase-memory-mcp-${osName}-${archName}${build}.${ext}`, exe: exeName(platform) };
}

/** The SHA-256 the checksums file gives `asset`, or null. */
function checksumFor(text: unknown, asset: string) {
  for (const line of String(text).split('\n')) {
    const m = /^([0-9a-f]{64})\s+\*?(\S+)\s*$/i.exec(line.trim());
    if (m && m[2] === asset) return present(m[1], 'checksum').toLowerCase();
  }
  return null;
}

async function fetchBuffer(url: string, fetchImpl: FetchFn, timeoutMs = 5 * 60 * 1000) {
  // A stalled download fails, so the tab can offer it again.
  const res = await fetchImpl(url, { headers: { 'User-Agent': 'axiboard' }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** The latest CBM release, or null when it cannot be read (offline, rate limit). */
async function latestCbm({ fetchImpl = globalThis.fetch }: { fetchImpl?: FetchFn } = {}) {
  try {
    const res = await fetchImpl(LATEST_API, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'axiboard' }, signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    const { tag_name: tag } = fieldsOf(await res.json());
    const version = typeof tag === 'string' ? tag.replace(/^v/, '') : '';
    return /^\d+\.\d+\.\d+$/.test(version) ? version : null;
  } catch {
    return null;
  }
}

function run(file: string, args: string[], opts: RunOptions = {}): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    childProcess.execFile(file, args, { encoding: 'utf8', timeout: 5 * 60 * 1000, maxBuffer: 4 * 1024 * 1024, ...opts }, (err, stdout, stderr) => {
      if (err) {
        const detail = String(stderr || stdout || '')
          .trim()
          .split('\n')
          .slice(-3)
          .join(' ');
        reject(new Error(detail ? `${err.message.split('\n')[0]}: ${detail}` : err.message));
      } else resolve({ stdout, stderr });
    });
  });
}

function tarCommand(platform: string = process.platform) {
  if (platform === 'win32') return path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  return 'tar';
}

/** CBM's installer refuses a folder that its group or anyone can write to, as a umask of 002 makes them. */
function dropSharedWrite(dir: string) {
  const { mode } = fs.statSync(dir);
  if (mode & 0o022) fs.chmodSync(dir, mode & 0o7755);
}

/** The release asset of this platform; throws when CBM ships none. */
function neededAsset(platform: string, arch: string) {
  const asset = assetFor(platform, arch);
  if (!asset) throw new Error(`codebase-memory-mcp has no build for ${platform}-${arch}`);
  return asset;
}

/** The archive of `asset` in the release of `version`, checked against the release's checksums file. */
async function verifiedArchive(version: string, asset: string, fetchImpl: FetchFn, onStep: (step: string) => void): Promise<Buffer> {
  onStep('download');
  const sums = (await fetchBuffer(`${RELEASES}/v${version}/checksums.txt`, fetchImpl, 30_000)).toString('utf8');
  const want = checksumFor(sums, asset);
  if (!want) throw new Error(`codebase-memory-mcp ${version} lists no ${asset}`);
  const archive = await fetchBuffer(`${RELEASES}/v${version}/${asset}`, fetchImpl);
  onStep('verify');
  const sha = crypto.createHash('sha256').update(archive).digest('hex');
  if (sha !== want) throw new Error(`codebase-memory-mcp ${version}: the download does not match its checksum`);
  return archive;
}

/** The binary of a checked archive, unpacked into `tmp`, once it reports the version asked for. */
async function unpackedBinary(tmp: string, asset: { name: string; exe: string }, archive: Buffer, { version, platform, runFile }: { version: string; platform: string; runFile: RunFile }): Promise<string> {
  const file = path.join(tmp, asset.name);
  fs.writeFileSync(file, archive);
  const unpacked = path.join(tmp, 'x');
  fs.mkdirSync(unpacked);
  await runFile(tarCommand(platform), ['-xf', file, '-C', unpacked]);
  dropSharedWrite(unpacked);
  const candidate = path.join(unpacked, asset.exe);
  const stat = fs.lstatSync(candidate, { throwIfNoEntry: false });
  if (!stat || !stat.isFile()) throw new Error(`codebase-memory-mcp ${version}: the archive has no ${asset.exe}`);
  fs.chmodSync(candidate, 0o755);
  if (platform === 'darwin') {
    // What CBM's install.sh does: an ad-hoc signature, so macOS runs it.
    await runFile('codesign', ['--sign', '-', '--force', candidate]).catch(() => {});
  }
  const { stdout } = await runFile(candidate, ['--version'], { timeout: 20000 });
  const got = parseVersion(stdout);
  if (!got || got.join('.') !== version) throw new Error(`codebase-memory-mcp ${version}: the download reports ${String(stdout).trim() || 'no version'}`);
  return candidate;
}

/** Lets the binary install itself into `installDir`; resolves to where it is then. */
async function installInto(candidate: string, installDir: string, exe: string, runFile: RunFile): Promise<string> {
  fs.mkdirSync(installDir, { recursive: true });
  dropSharedWrite(installDir);
  await runFile(candidate, ['install', '-y', '--force', `--dir=${installDir}`, '--skip-config']);
  const dest = path.join(installDir, exe);
  if (!fs.existsSync(dest)) throw new Error(`codebase-memory-mcp did not install into ${installDir}`);
  return dest;
}

/**
 * Download CBM `version`, check it, and let it install itself into
 * `installDir` without touching any agent's configuration. Resolves to the
 * installed { path, version }. `onStep` hears 'download', 'verify', 'install'.
 */
async function downloadCbm({
  version = CBM_VERSION,
  platform = process.platform,
  arch = process.arch,
  installDir = defaultInstallDir({ platform }),
  fetchImpl = globalThis.fetch,
  runFile = run,
  tmpRoot = os.tmpdir(),
  onStep = () => {},
}: {
  version?: string;
  platform?: string;
  arch?: string;
  installDir?: string;
  fetchImpl?: FetchFn;
  runFile?: RunFile;
  tmpRoot?: string;
  onStep?: (step: string) => void;
} = {}) {
  const asset = neededAsset(platform, arch);
  const archive = await verifiedArchive(version, asset.name, fetchImpl, onStep);
  const tmp = fs.mkdtempSync(path.join(tmpRoot, 'cbm-'));
  try {
    const candidate = await unpackedBinary(tmp, asset, archive, { version, platform, runFile });
    onStep('install');
    return { path: await installInto(candidate, installDir, asset.exe, runFile), version };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const api = {
  CBM_VERSION,
  MIN_VERSION,
  SERVER_NAME,
  RELEASE_PAGE,
  exeName,
  defaultInstallDir,
  parseVersion,
  versionAtLeast,
  isNewerVersion,
  readVersion,
  claudeConfigPath,
  registeredServer,
  codexConfigPath,
  codexRegistered,
  opencodeRegistered,
  locateCbm,
  listCbm,
  assetFor,
  checksumFor,
  latestCbm,
  downloadCbm,
  createCbmLocate,
};

module.exports = api;
