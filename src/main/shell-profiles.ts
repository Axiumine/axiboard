// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import path from 'path';
import fs from 'fs';
import childProcess from 'child_process';
import { fieldsOf, messageOf, isList } from '../common/unknown-values';
import { present } from '../common/present';

/** One shell the terminal can start: `args` come first (wsl.exe -d <distro>). */
export interface ShellProfile {
  id: string;
  name: string;
  path: string;
  args?: string[];
}

// --- Cross-platform shell resolution ---
export const isWindows: boolean = process.platform === 'win32';

/** The profile of a WSL distribution: the name of the distribution is all that starts it. */
const wslProfile = (distro: string): ShellProfile => ({ id: 'wsl:' + distro, name: 'WSL — ' + distro, path: 'wsl.exe', args: ['-d', distro] });

/** The profile an id names when it is a WSL one, on Windows: it is known without any listing. */
function namedWslProfile(id: unknown): ShellProfile | null {
  const distro = isWindows && typeof id === 'string' && id.startsWith('wsl:') ? id.slice('wsl:'.length) : '';
  return distro ? wslProfile(distro) : null;
}

/** The first of `candidates` that is there, as the profile `id`; none when none is. */
function firstInstalled(id: string, name: string, candidates: string[]): ShellProfile[] {
  const found = candidates.find((p) => p && fs.existsSync(p));
  return found ? [{ id, name, path: found }] : [];
}

const gitBashCandidates = (programFiles: string): string[] => [path.join(programFiles, 'Git', 'bin', 'bash.exe'), path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Git', 'bin', 'bash.exe'), path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'bin', 'bash.exe')];

function windowsProfiles(wslList: string): ShellProfile[] {
  const comspec = process.env.COMSPEC || 'C:\\WINDOWS\\system32\\cmd.exe';
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const systemRoot = process.env.SystemRoot || 'C:\\WINDOWS';
  // PowerShell 7+ (pwsh)
  const pwsh = ['7', '7-preview'].map((version) => path.join(programFiles, 'PowerShell', version, 'pwsh.exe'));
  // Windows PowerShell 5.x
  const ps5 = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  // WSL distributions
  const distros = wslList
    .replace(/\0/g, '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  return [
    ...firstInstalled('cmd', 'Command Prompt', [comspec]),
    ...firstInstalled('pwsh', 'PowerShell 7', pwsh),
    ...firstInstalled('powershell', 'Windows PowerShell', [ps5]),
    ...firstInstalled('git-bash', 'Git Bash', gitBashCandidates(programFiles)),
    ...firstInstalled('msys2', 'MSYS2', ['C:\\msys64\\usr\\bin\\bash.exe']),
    ...distros.map(wslProfile),
  ];
}

const SHELL_NAMES: Record<string, string> = {
  zsh: 'Zsh',
  bash: 'Bash',
  sh: 'POSIX Shell',
  fish: 'Fish',
  nu: 'Nushell',
  pwsh: 'PowerShell',
  dash: 'Dash',
  ksh: 'Korn Shell',
  tcsh: 'tcsh',
  csh: 'C Shell',
};

/** The shells of /etc/shells, the canonical list of macOS and Linux; throws when it cannot be read. */
function listedShells(): ShellProfile[] {
  const profiles: ShellProfile[] = [];
  const seen = new Set<string>();
  const lines = fs
    .readFileSync('/etc/shells', 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  for (const shellPath of lines) {
    if (!fs.existsSync(shellPath)) continue;
    const base = path.basename(shellPath);
    // Deduplicate by basename (e.g. /bin/bash and /usr/bin/bash)
    if (seen.has(base)) continue;
    seen.add(base);
    const name = SHELL_NAMES[base] || base;
    profiles.push({ id: base, name, path: shellPath });
  }
  return profiles;
}

/** For when /etc/shells is unreadable. */
function fallbackShells(): ShellProfile[] {
  const known: [string, string, string][] = [
    ['zsh', 'Zsh', '/bin/zsh'],
    ['bash', 'Bash', '/bin/bash'],
    ['sh', 'POSIX Shell', '/bin/sh'],
  ];
  return known.flatMap(([id, name, p]) => firstInstalled(id, name, [p]));
}

// Discover available shell profiles on this system.
// Returns an array of { id, name, path, args? } objects. On Windows the WSL
// distributions are those of `wslList`, the output of `wsl.exe --list --quiet`:
// wsl.exe is never run here, where it would have to be waited for.
export function discoverShellProfiles(wslList = ''): ShellProfile[] {
  if (isWindows) return windowsProfiles(wslList);
  try {
    return listedShells();
  } catch {
    return fallbackShells();
  }
}

const isWslProfile = (profile: ShellProfile): boolean => profile.id.startsWith('wsl:');

// wsl.exe has answered once, if only that it has none to list: the distributions of the kept list are those of the computer.
let _wslAnswered = false;

/**
 * The same profiles without stopping the app for `wsl.exe`, which can take seconds: its list is waited for in the background.
 * A wsl.exe that fails or does not answer says nothing about the distributions: the ones in `known` stay.
 */
export async function discoverShellProfilesAsync(known: readonly ShellProfile[] = []): Promise<ShellProfile[]> {
  if (!isWindows) return discoverShellProfiles();
  const list = await new Promise<string | null>((resolve) => {
    // From System32, not from the PATH: nothing a folder of the PATH holds may stand in for it.
    const wsl = path.join(process.env.SystemRoot || 'C:\\WINDOWS', 'System32', 'wsl.exe');
    childProcess.execFile(wsl, ['--list', '--quiet'], { timeout: 5000, encoding: 'utf8', windowsHide: true }, (err, stdout) => {
      // An exit code is an answer (no WSL, no distribution); a wsl.exe that did not start or was stopped for its time gave none.
      _wslAnswered ||= !err || typeof err.code === 'number';
      resolve(err ? null : stdout);
    });
  });
  const profiles = discoverShellProfiles(list ?? '');
  return list === null ? profiles.concat(known.filter(isWslProfile)) : profiles;
}

// Cache profiles (discovered once on startup, refreshed via IPC if needed).
// Until wsl.exe has answered, the list has no WSL distribution.
let _shellProfiles: ShellProfile[] | null = null;
export function getShellProfiles(): ShellProfile[] {
  if (!_shellProfiles) _shellProfiles = discoverShellProfiles();
  return _shellProfiles;
}

let _refreshing: Promise<ShellProfile[]> | null = null;
/** Discovers the profiles again, one discovery at a time, and keeps them for the callers that cannot wait (getShellProfiles). */
export function refreshShellProfiles(): Promise<ShellProfile[]> {
  _refreshing ??= discoverShellProfilesAsync(_shellProfiles ?? [])
    .then((profiles) => {
      _shellProfiles = profiles;
      return profiles;
    })
    .finally(() => {
      _refreshing = null;
    });
  return _refreshing;
}

/**
 * The profiles to choose from, for what can wait for wsl.exe. With `again` they are looked for once more; without it, a
 * listing under way is waited for, else what is known is given. Unless told, they are looked for again only on Windows
 * while wsl.exe has not answered yet. The WSL one the global settings name is among them even when wsl.exe did not list
 * it, so a saved choice is neither refused nor replaced for it.
 */
export async function shellProfileChoices(settings: unknown, again: boolean = isWindows && !_wslAnswered): Promise<ShellProfile[]> {
  let listed: ShellProfile[] | null = null;
  try {
    listed = again ? await refreshShellProfiles() : await _refreshing;
  } catch {
    // A listing that cannot be made is said where it is started as the app loads; here the known shells will do.
  }
  const profiles = listed ?? getShellProfiles();
  const saved = namedWslProfile(fieldsOf(settings).shellProfile);
  return saved && !profiles.some((p) => p.id === saved.id) ? [...profiles, saved] : profiles;
}

/** The ids a saved shell profile is checked against. */
export const shellProfileIdChoices = async (settings: unknown): Promise<string[]> => (await shellProfileChoices(settings, false)).map((p) => p.id);

// On Windows the list is made as the app starts, so that it is there, with its distributions, as soon as wsl.exe answers.
if (isWindows) {
  refreshShellProfiles().catch((err: unknown) => console.warn('[shell-profiles] could not list the shells', messageOf(err)));
}

/** The profile chosen in the settings, when it can be started; null to choose one here. */
function chosenShell(profileId: string): ShellProfile | null {
  // A distribution that is no longer there is started too: wsl.exe says so in the terminal.
  const wsl = namedWslProfile(profileId);
  if (wsl) return wsl;
  const profile = getShellProfiles().find((p) => p.id === profileId);
  return profile && fs.existsSync(profile.path) ? profile : null;
}

const autoShell = (shellPath: string): ShellProfile => ({ id: 'auto', name: 'Auto', path: shellPath });

/** Git Bash or MSYS2 where one is, else PowerShell or cmd. */
function windowsShell(): ShellProfile {
  // 2. Look for Git Bash in common locations
  const candidates = [...gitBashCandidates(process.env.ProgramFiles || 'C:\\Program Files'), 'C:\\msys64\\usr\\bin\\bash.exe'];
  const found = candidates.find((c) => c && fs.existsSync(c));
  // 3. Fall back to PowerShell / cmd
  return autoShell(found ?? (process.env.COMSPEC || 'powershell.exe'));
}

/** Unix fallback chain. */
function unixShell(): ShellProfile {
  return autoShell(['/bin/zsh', '/bin/bash', '/bin/sh'].find((s) => fs.existsSync(s)) ?? '/bin/sh');
}

export function resolveShell(profileId?: string | null): ShellProfile {
  // If a profile is selected, use it
  const chosen = profileId && profileId !== 'auto' ? chosenShell(profileId) : null;
  if (chosen) return chosen;

  // Auto: original detection logic
  // 1. Respect explicit SHELL env (set by Git Bash, MSYS2, WSL, etc.)
  if (process.env.SHELL && fs.existsSync(process.env.SHELL)) return autoShell(process.env.SHELL);
  return isWindows ? windowsShell() : unixShell();
}

// Convert a Windows path to a WSL /mnt/ path
export function windowsToWslPath(winPath: string): string;
export function windowsToWslPath(winPath: string | null | undefined): string | null | undefined;
export function windowsToWslPath(winPath: string | null | undefined): string | null | undefined {
  if (!winPath) return winPath;
  // C:\Users\foo → /mnt/c/Users/foo
  const normalized = winPath.replace(/\\/g, '/');
  const match = /^([A-Za-z]):(\/.*)/.exec(normalized);
  if (match) return '/mnt/' + present(match[1], 'drive').toLowerCase() + present(match[2], 'path');
  return normalized;
}

export function isWslShell(shellPath: string): boolean {
  const base = path.basename(shellPath).toLowerCase();
  return base === 'wsl.exe' || base === 'wsl';
}

/** A shell of the Bourne family by the name of its program: bash, zsh or sh. */
const isBourne = (base: string): boolean => base.includes('bash') || base.includes('zsh') || base === 'sh';

const isPowerShell = (base: string): boolean => base.includes('powershell') || base.includes('pwsh');

/** Whether a shell reads a single-quoted word as POSIX does. */
const quotesAsPosix = (base: string, shellPath: string): boolean => isBourne(base) || ['dash', 'ksh', 'fish', 'nu'].includes(base) || isWslShell(shellPath);

// Shell-quote one argv token per shell family
export function quoteArgForShell(shellPath: string, value: unknown): string {
  const written = String(value);
  const s = value == null ? '' : written;
  const base = path.basename(shellPath).toLowerCase();

  if (quotesAsPosix(base, shellPath)) {
    // POSIX: wrap in single quotes, escape embedded single quotes as '\''
    return "'" + s.replace(/'/g, "'\\''") + "'";
  }
  if (isPowerShell(base)) {
    // PowerShell: single-quoted string, escape a quote by doubling it. The curly and low quotes end the string too.
    return "'" + s.replace(/['\u2018\u2019\u201A\u201B]/g, '$&$&') + "'";
  }
  // cmd.exe: double-quote, escape " as \" and ^-escape shell metachars
  const escaped = s.replace(/"/g, '\\"').replace(/([&|<>^%])/g, '^$1');
  return '"' + escaped + '"';
}

export function quoteArgvForShell(shellPath: string, argv: unknown[]): string {
  return argv.map((a) => quoteArgForShell(shellPath, a)).join(' ');
}

/**
 * The shells that source a project's local.sh: bash, zsh and sh, the same
 * family shellArgs starts with -l -i. Not WSL, whose paths differ, nor fish,
 * nu, PowerShell or cmd, which have no `.` for a POSIX file.
 */
export function isPosixShell(shellPath: string | null | undefined): boolean {
  if (!shellPath || isWslShell(shellPath)) return false;
  return isBourne(path.basename(shellPath).toLowerCase());
}

/**
 * What goes in front of a session's command so its shell sources the
 * environment files first, in order: `set -a; . 'a'; . 'b'; set +a; `.
 * Between set -a and set +a, a plain VAR=value line is exported too. Empty
 * when there are none or the shell is not one of isPosixShell's. Git Bash on
 * Windows gets the paths with forward slashes.
 */
export function envSourcePrefix(shellPath: string, files: unknown, { windows = isWindows }: { windows?: boolean } = {}): string {
  if (!isPosixShell(shellPath) || !isList(files) || !files.length) return '';
  const sources = files.map((file) => '. ' + quoteArgForShell(shellPath, windows ? String(file).replace(/\\/g, '/') : file));
  return `set -a; ${sources.join('; ')}; set +a; `;
}

/**
 * What goes after the environment files and in front of the command, so that
 * Claude Code runs with the account chosen in the app (claude-accounts.ts):
 * its CLAUDE_CONFIG_DIR, or null to unset the variable (~/.claude). Empty for
 * a shell that is not one of isPosixShell's, which gets it in its environment.
 */
export function claudeAccountPrefix(shellPath: string, configDir: string | null): string {
  if (!isPosixShell(shellPath)) return '';
  return configDir === null ? 'unset CLAUDE_CONFIG_DIR; ' : `export CLAUDE_CONFIG_DIR=${quoteArgForShell(shellPath, configDir)}; `;
}

/**
 * For a conversation that goes on (a resume or a fork): Claude Code only finds
 * it in the account that keeps it. Nothing changes when the account in force
 * has its `transcript` (its path inside the account's folder, as accounts that
 * share their conversations do); else the one of `configDir` takes its place.
 */
export function claudeConversationPrefix(shellPath: string, configDir: string | null, transcript: string): string {
  if (!isPosixShell(shellPath)) return '';
  return `[ -e "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/"${quoteArgForShell(shellPath, transcript)} ] || ${claudeAccountPrefix(shellPath, configDir)}`;
}

// Startup files can override the inherited proxy settings. Extend the final
// values after sourcing those files, before starting the authenticated CLI.
export function loopbackProxyPrefix(shellPath: string, address: unknown): string {
  if (!isPosixShell(shellPath) && !isWslShell(shellPath)) return '';
  const suffix = quoteArgForShell(shellPath, address);
  return (
    '_ax_proxy_upper="${NO_PROXY:-${no_proxy:-}}" _ax_proxy_lower="${no_proxy:-${NO_PROXY:-}}"; ' +
    'case "$_ax_proxy_upper" in "*") ;; *) _ax_proxy_upper="${_ax_proxy_upper:+$_ax_proxy_upper,}"' +
    suffix +
    ';; esac; ' +
    'case "$_ax_proxy_lower" in "*") ;; *) _ax_proxy_lower="${_ax_proxy_lower:+$_ax_proxy_lower,}"' +
    suffix +
    ';; esac; ' +
    'export NO_PROXY="$_ax_proxy_upper" no_proxy="$_ax_proxy_lower" && unset _ax_proxy_upper _ax_proxy_lower && '
  );
}

/** The arguments of a shell that runs `cmd`. */
function commandArgs(base: string, cmd: string): string[] {
  if (isBourne(base)) return ['-l', '-i', '-c', cmd];
  if (base === 'fish' || base === 'nu') return ['-l', '-c', cmd];
  if (isPowerShell(base)) return ['-NoLogo', '-Command', cmd];
  return ['/C', cmd];
}

/** The arguments of a shell a terminal is typed into. */
function promptArgs(base: string): string[] {
  if (isBourne(base) || base === 'fish' || base === 'nu') return ['-l', '-i'];
  if (isPowerShell(base)) return ['-NoLogo', '-NoExit'];
  return [];
}

// Returns spawn args appropriate for the resolved shell
export function shellArgs(shellPath: string, cmd?: string | null, extraArgs?: string[] | null): string[] {
  const base = path.basename(shellPath).toLowerCase();

  // WSL: pass command via -- to the distribution shell
  // cwd is handled separately via --cd in the spawn call
  if (isWslShell(shellPath)) return [...(extraArgs || []), '--', 'bash', '-l', '-i', ...(cmd ? ['-c', cmd] : [])];

  return cmd ? commandArgs(base, cmd) : promptArgs(base);
}
