// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands the check of the installation gives to copy, for the terminal a computer usually has: a POSIX shell on macOS
// and Linux, PowerShell on Windows. None of them names a folder of the user: the home is written $HOME, a program is named
// in full only where the system puts apps, and a data folder in a place of the user's own is named by its variable.
import path from 'node:path';
import type { InstallationFinding } from '../../../shared/src/installation';

export interface Computer {
  platform: string;
  arch: string;
  home: string;
}

type ByPlatform = Readonly<{ mac?: string; windows?: string; linux?: string }>;

/** How each program is installed, as its own project says. */
const INSTALL = {
  claude: { mac: 'curl -fsSL https://claude.ai/install.sh | bash', linux: 'curl -fsSL https://claude.ai/install.sh | bash', windows: 'irm https://claude.ai/install.ps1 | iex' },
  codex: { mac: 'npm install -g @openai/codex', linux: 'npm install -g @openai/codex', windows: 'npm install -g @openai/codex' },
  // OpenCode 2, the one Axiboard reads: the npm package of the first one has another name.
  opencode: { mac: 'curl -fsSL https://opencode.ai/install | bash', linux: 'curl -fsSL https://opencode.ai/install | bash', windows: 'npm install -g @opencode/cli' },
  gh: { mac: 'brew install gh', windows: 'winget install --id GitHub.cli' },
  glab: { mac: 'brew install glab', windows: 'winget install --id GLab.GLab' },
  cbm: {
    mac: 'curl -fsSL https://raw.githubusercontent.com/DeusData/codebase-memory-mcp/main/install.sh | bash',
    linux: 'curl -fsSL https://raw.githubusercontent.com/DeusData/codebase-memory-mcp/main/install.sh | bash',
  },
  hc: {
    mac: 'curl -fsSL https://releases.herdr.dev/core/install.sh | sh',
    linux: 'curl -fsSL https://releases.herdr.dev/core/install.sh | sh',
    windows: 'irm https://releases.herdr.dev/core/install.ps1 | iex',
  },
} as const satisfies Record<string, ByPlatform>;

export type Installable = keyof typeof INSTALL;

function forPlatform(commands: ByPlatform, platform: string): string | undefined {
  if (platform === 'darwin') return commands.mac;
  return platform === 'win32' ? commands.windows : commands.linux;
}

export const installCommand = (program: Installable, { platform }: Computer): string | undefined => forPlatform(INSTALL[program], platform);

export const withCommand = (finding: InstallationFinding, command: string | undefined): InstallationFinding => (command === undefined ? finding : { ...finding, command });

/** `finding`, with the command that installs the program where there is one for this system. */
export const withInstall = (finding: InstallationFinding, program: Installable, computer: Computer): InstallationFinding => withCommand(finding, installCommand(program, computer));

/** Where each system puts apps, for all users and in the home folder: any other place is of the user's choosing. */
const APPS = {
  mac: { shared: /^\/Applications\/[^/]+\.app\//, own: /^Applications\/[^/]+\.app\// },
  windows: { shared: /^[A-Z]:\\Program Files(?: \(x86\))?\\/i, own: /^AppData\\Local\\Programs\\/i },
  linux: { shared: /^\/(?:opt|usr)\// },
} as const satisfies Record<string, { shared: RegExp; own?: RegExp }>;
/** What would not stay as it is between double quotes, in either shell. */
const NOT_PLAIN = [/["$`\r\n]/, /\\$/];

function appsOf(platform: string): { shared: RegExp; own?: RegExp } {
  if (platform === 'darwin') return APPS.mac;
  return platform === 'win32' ? APPS.windows : APPS.linux;
}

/** `file` as a terminal runs it, or null when that would tell a folder that is not one of the system's for apps. */
function programInShell(file: string, { platform, home }: Computer): string | null {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one character or the last one, with nothing repeated
  if (NOT_PLAIN.some((sign) => sign.test(file))) return null;
  const rules = platform === 'win32' ? path.win32 : path.posix;
  const { shared, own } = appsOf(platform);
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored patterns whose one repetition stops at the next slash
  const inHome = rules.relative(home, file);
  const isInHome = own?.test(inHome) ?? false;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored patterns whose one repetition stops at the next slash
  if (!isInHome && !shared.test(file)) return null;
  const shown = isInHome ? `$HOME${rules.sep}${inHome}` : file;
  const quoted = `"${shown}"`;
  return platform === 'win32' ? `& ${quoted}` : quoted;
}

/** The sign-in of gh or glab. The copy that comes with the app is not in PATH, so it is named in full, or another is installed first. */
export function signInCommand(program: 'gh' | 'glab', copy: { path: string; isBundled: boolean }, computer: Computer): string {
  const signIn = `${program} auth login`;
  if (!copy.isBundled) return signIn;
  const inShell = programInShell(copy.path, computer);
  if (inShell) return `${inShell} auth login`;
  const install = installCommand(program, computer);
  return install ? `${install}\n${signIn}` : signIn;
}

/** The app's data folder as a terminal reads it: one of the app's own names in the home, else the variable that set it. */
export function dataFolderInShell(dataDir: string, { platform, home }: Computer): string {
  const rules = platform === 'win32' ? path.win32 : path.posix;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- an anchored name with nothing repeated
  const name = rules.basename(dataDir);
  const isOwn = rules.dirname(dataDir) === home && /^\.axiboard(-dev|-test)?$/.test(name);
  if (isOwn) return `"$HOME${rules.sep}${name}"`;
  // With :? a terminal that does not have the variable stops there, and never runs the command on the root folder.
  return platform === 'win32' ? '"$env:AXIBOARD_DATA_DIR"' : '"${AXIBOARD_DATA_DIR:?}"';
}

/** Gives the user the data folder back. */
export function writableCommand(folder: string, { platform }: Computer): string {
  return platform === 'win32' ? `icacls ${folder} /grant "\${env:USERNAME}:(OI)(CI)F"` : `chmod u+rwx ${folder}`;
}

/** What takes the room in the data folder, the largest last. */
export function roomCommand(folder: string, { platform }: Computer): string | undefined {
  return platform === 'win32' ? undefined : `du -sh ${folder}/* | sort -h`;
}

/** Which program listens on a port. */
export function portCommand(port: number, { platform }: Computer): string {
  if (platform === 'darwin') return `lsof -nP -iTCP:${port} -sTCP:LISTEN`;
  return platform === 'win32' ? `netstat -ano | findstr :${port}` : `ss -ltnp 'sport = :${port}'`;
}

/**
 * The folders of the home that hold programs and nothing that stands for another one. A version manager's (nvm, fnm, volta,
 * asdf, mise) has its own node and npm too: in PATH they would answer in place of the ones the user chose.
 */
const PROGRAMS_ONLY: ReadonlySet<string> = new Set(['.local/bin', '.opencode/bin', '.claude/local', '.bun/bin', '.npm-global/bin']);

/** What a login bash reads: the first of these that is there, and no other. */
const BASH_LOGIN = ['.bash_profile', '.bash_login', '.profile'] as const;

/** The file where a line for every terminal of this shell goes, as the shell itself names it. */
function startFile(shell: string, { platform, home }: Computer, exists: (file: string) => boolean): string | undefined {
  const name = path.posix.basename(shell);
  if (name === 'zsh') return '"${ZDOTDIR:-$HOME}/.zshrc"';
  if (name !== 'bash') return undefined;
  if (platform !== 'darwin') return '~/.bashrc';
  // macOS opens login shells. A new .bash_profile would hide a .profile that is there.
  return `~/${BASH_LOGIN.find((file) => exists(path.posix.join(home, file))) ?? BASH_LOGIN[0]}`;
}

/** Adds a folder of the home at the end of the PATH of the user's shell, for good; nothing for another folder or shell. */
export function pathCommand(dir: string, shell: string, computer: Computer, exists: (file: string) => boolean): string | undefined {
  if (computer.platform === 'win32') return undefined;
  const inHome = path.posix.relative(computer.home, dir);
  const file = startFile(shell, computer, exists);
  return file !== undefined && PROGRAMS_ONLY.has(inHome) ? `echo 'export PATH="$PATH:$HOME/${inHome}"' >> ${file}` : undefined;
}
