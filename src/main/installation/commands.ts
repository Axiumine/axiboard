// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands the check of the installation gives to copy, for the terminal a computer usually has: a POSIX shell on macOS
// and Linux, PowerShell on Windows. None of them names a folder of the user: the home is written $HOME, and a program or a
// data folder in a place of the user's own gets a command that does without its path, or none.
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
    mac: 'curl -fsSL https://releases.herdr.dev/core/install.sh | sh', linux: 'curl -fsSL https://releases.herdr.dev/core/install.sh | sh',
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

/** Where an app is installed inside the home folder, by the systems' own habits: nothing there is of the user's choosing. */
const USUAL_IN_HOME = /^(Applications|AppData[\\/]Local[\\/]Programs)[\\/]/;
/** What would not stay as it is between double quotes, in either shell. */
const NOT_PLAIN = /["$`\r\n]|(?:\\$)/;

/** `file` as a terminal runs it, or null when that would tell a folder of the user's own. */
export function programInShell(file: string, { platform, home }: Computer): string | null {
  const rules = platform === 'win32' ? path.win32 : path.posix;
  const inHome = rules.relative(home, file);
  const isInHome = !inHome.startsWith('..') && !rules.isAbsolute(inHome);
  if (NOT_PLAIN.test(file) || (isInHome && !USUAL_IN_HOME.test(inHome))) return null;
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

/** Adds a folder of the home to the PATH of the user's shell, for good; nothing for a shell written another way. */
export function pathCommand(dir: string, shell: string, { platform, home }: Computer): string | undefined {
  const inHome = path.posix.relative(home, dir);
  const file = { zsh: '~/.zshrc', bash: platform === 'darwin' ? '~/.bash_profile' : '~/.bashrc' }[path.posix.basename(shell)];
  if (platform === 'win32' || file === undefined || !/^\.[\w./-]+$/.test(inHome) || inHome.startsWith('..')) return undefined;
  return `echo 'export PATH="$HOME/${inHome}:$PATH"' >> ${file}`;
}
