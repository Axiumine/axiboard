// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import path from 'path';
import fs from 'fs';
import childProcess from 'child_process';
import { fieldsOf, messageOf, isList } from '../common/unknown-values';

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

// Discover available shell profiles on this system.
// Returns an array of { id, name, path, args? } objects. On Windows the WSL
// distributions are those of `wslList`, the output of `wsl.exe --list --quiet`:
// wsl.exe is never run here, where it would have to be waited for.
export function discoverShellProfiles(wslList = ''): ShellProfile[] {
  const profiles: ShellProfile[] = [];

  if (isWindows) {
    // CMD
    const comspec = process.env.COMSPEC || 'C:\\WINDOWS\\system32\\cmd.exe';
    if (fs.existsSync(comspec)) {
      profiles.push({ id: 'cmd', name: 'Command Prompt', path: comspec });
    }

    // PowerShell 7+ (pwsh)
    const pwshCandidates = [
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'PowerShell', '7', 'pwsh.exe'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'PowerShell', '7-preview', 'pwsh.exe'),
    ];
    for (const p of pwshCandidates) {
      if (fs.existsSync(p)) {
        profiles.push({ id: 'pwsh', name: 'PowerShell 7', path: p });
        break;
      }
    }

    // Windows PowerShell 5.x
    const ps5 = path.join(process.env.SystemRoot || 'C:\\WINDOWS', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    if (fs.existsSync(ps5)) {
      profiles.push({ id: 'powershell', name: 'Windows PowerShell', path: ps5 });
    }

    // Git Bash
    const gitBashCandidates = [
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'bin', 'bash.exe'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Git', 'bin', 'bash.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'bin', 'bash.exe'),
    ];
    for (const p of gitBashCandidates) {
      if (p && fs.existsSync(p)) {
        profiles.push({ id: 'git-bash', name: 'Git Bash', path: p });
        break;
      }
    }

    // MSYS2
    if (fs.existsSync('C:\\msys64\\usr\\bin\\bash.exe')) {
      profiles.push({ id: 'msys2', name: 'MSYS2', path: 'C:\\msys64\\usr\\bin\\bash.exe' });
    }

    // WSL distributions
    const distros = wslList.replace(/\0/g, '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    profiles.push(...distros.map(wslProfile));
  } else {
    // macOS / Linux: read /etc/shells for the canonical list
    const seen = new Set<string>();
    const shellNames: Record<string, string> = {
      'zsh': 'Zsh', 'bash': 'Bash', 'sh': 'POSIX Shell',
      'fish': 'Fish', 'nu': 'Nushell', 'pwsh': 'PowerShell',
      'dash': 'Dash', 'ksh': 'Korn Shell', 'tcsh': 'tcsh', 'csh': 'C Shell',
    };
    try {
      const lines = fs.readFileSync('/etc/shells', 'utf8').split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'));
      for (const shellPath of lines) {
        if (!fs.existsSync(shellPath)) continue;
        const base = path.basename(shellPath);
        // Deduplicate by basename (e.g. /bin/bash and /usr/bin/bash)
        if (seen.has(base)) continue;
        seen.add(base);
        const name = shellNames[base] || base;
        profiles.push({ id: base, name, path: shellPath });
      }
    } catch {
      // Fallback if /etc/shells is unreadable
      const fallback: [string, string, string][] = [
        ['zsh', 'Zsh', '/bin/zsh'],
        ['bash', 'Bash', '/bin/bash'],
        ['sh', 'POSIX Shell', '/bin/sh'],
      ];
      for (const [id, name, p] of fallback) {
        if (fs.existsSync(p)) {
          profiles.push({ id, name, path: p });
        }
      }
    }
  }

  return profiles;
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
  _refreshing ??= discoverShellProfilesAsync(_shellProfiles ?? []).then((profiles) => {
    _shellProfiles = profiles;
    return profiles;
  }).finally(() => { _refreshing = null; });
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
export const shellProfileIdChoices = async (settings: unknown): Promise<string[]> =>
  (await shellProfileChoices(settings, false)).map((p) => p.id);

// On Windows the list is made as the app starts, so that it is there, with its distributions, as soon as wsl.exe answers.
if (isWindows) {
  refreshShellProfiles().catch((err: unknown) => console.warn('[shell-profiles] could not list the shells', messageOf(err)));
}

export function resolveShell(profileId?: string | null): ShellProfile {
  // If a profile is selected, use it
  if (profileId && profileId !== 'auto') {
    // A distribution that is no longer there is started too: wsl.exe says so in the terminal.
    const wsl = namedWslProfile(profileId);
    if (wsl) return wsl;
    const profile = getShellProfiles().find((p) => p.id === profileId);
    if (profile && fs.existsSync(profile.path)) return profile;
  }

  // Auto: original detection logic
  // 1. Respect explicit SHELL env (set by Git Bash, MSYS2, WSL, etc.)
  if (process.env.SHELL && fs.existsSync(process.env.SHELL)) {
    return { id: 'auto', name: 'Auto', path: process.env.SHELL };
  }

  if (isWindows) {
    // 2. Look for Git Bash in common locations
    const candidates = [
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'bin', 'bash.exe'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Git', 'bin', 'bash.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'bin', 'bash.exe'),
      'C:\\msys64\\usr\\bin\\bash.exe',
    ];
    for (const c of candidates) {
      if (c && fs.existsSync(c)) return { id: 'auto', name: 'Auto', path: c };
    }
    // 3. Fall back to PowerShell / cmd
    return { id: 'auto', name: 'Auto', path: process.env.COMSPEC || 'powershell.exe' };
  }

  // Unix fallback chain
  for (const s of ['/bin/zsh', '/bin/bash', '/bin/sh']) {
    if (fs.existsSync(s)) return { id: 'auto', name: 'Auto', path: s };
  }
  return { id: 'auto', name: 'Auto', path: '/bin/sh' };
}

// Convert a Windows path to a WSL /mnt/ path
export function windowsToWslPath<T extends string | null | undefined>(winPath: T): T | string {
  if (!winPath) return winPath;
  // C:\Users\foo → /mnt/c/Users/foo
  const normalized = winPath.replace(/\\/g, '/');
  const match = normalized.match(/^([A-Za-z]):(\/.*)/);
  if (match) return '/mnt/' + match[1].toLowerCase() + match[2];
  return normalized;
}

export function isWslShell(shellPath: string): boolean {
  const base = path.basename(shellPath).toLowerCase();
  return base === 'wsl.exe' || base === 'wsl';
}

// Shell-quote one argv token per shell family
export function quoteArgForShell(shellPath: string, value: unknown): string {
  const s = value == null ? '' : String(value);
  const base = path.basename(shellPath).toLowerCase();
  const isBashLike = base.includes('bash') || base.includes('zsh') || base === 'sh' || base === 'dash' || base === 'ksh' || base === 'fish' || base === 'nu' || isWslShell(shellPath);
  const isPowerShell = base.includes('powershell') || base.includes('pwsh');

  if (isBashLike) {
    // POSIX: wrap in single quotes, escape embedded single quotes as '\''
    return "'" + s.replace(/'/g, "'\\''") + "'";
  }
  if (isPowerShell) {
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
  const base = path.basename(shellPath).toLowerCase();
  return base.includes('bash') || base.includes('zsh') || base === 'sh';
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
  return '_ax_proxy_upper="${NO_PROXY:-${no_proxy:-}}" _ax_proxy_lower="${no_proxy:-${NO_PROXY:-}}"; ' +
    'case "$_ax_proxy_upper" in "*") ;; *) _ax_proxy_upper="${_ax_proxy_upper:+$_ax_proxy_upper,}"' + suffix + ';; esac; ' +
    'case "$_ax_proxy_lower" in "*") ;; *) _ax_proxy_lower="${_ax_proxy_lower:+$_ax_proxy_lower,}"' + suffix + ';; esac; ' +
    'export NO_PROXY="$_ax_proxy_upper" no_proxy="$_ax_proxy_lower" && unset _ax_proxy_upper _ax_proxy_lower && ';
}

// Returns spawn args appropriate for the resolved shell
export function shellArgs(shellPath: string, cmd?: string | null, extraArgs?: string[] | null): string[] {
  const base = path.basename(shellPath).toLowerCase();
  const isBashLike = base.includes('bash') || base.includes('zsh') || base === 'sh';
  const isFish = base === 'fish';
  const isNushell = base === 'nu';

  // WSL: pass command via -- to the distribution shell
  // cwd is handled separately via --cd in the spawn call
  if (isWslShell(shellPath)) {
    if (cmd) return [...(extraArgs || []), '--', 'bash', '-l', '-i', '-c', cmd];
    return [...(extraArgs || []), '--', 'bash', '-l', '-i'];
  }

  if (cmd) {
    if (isBashLike) return ['-l', '-i', '-c', cmd];
    if (isFish) return ['-l', '-c', cmd];
    if (isNushell) return ['-l', '-c', cmd];
    if (base.includes('powershell') || base.includes('pwsh')) return ['-NoLogo', '-Command', cmd];
    return ['/C', cmd];
  }
  if (isBashLike) return ['-l', '-i'];
  if (isFish) return ['-l', '-i'];
  if (isNushell) return ['-l', '-i'];
  if (base.includes('powershell') || base.includes('pwsh')) return ['-NoLogo', '-NoExit'];
  return [];
}
