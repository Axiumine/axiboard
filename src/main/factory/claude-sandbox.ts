// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-sandbox.ts: the settings of Claude Code's own sandbox for a builder (the rule `sandboxBuilder`). Its commands write in the worktree
// (the working folder), in the git data a commit needs, in the temporary folder and in the caches of the package managers. They cannot
// change the hooks or the configuration of the repository, or read the credentials of the user, but for the key that signs the commits.
//
// Verified with the real CLI (claude 2.1.355 on macOS, a linked worktree, dontAsk mode, headless): `npm install` and a commit signed with an
// SSH key work in the worktree; a write beside it, to .git/hooks and to .git/config is refused; with `allowedDomains: ["*"]` the npm
// registry answers, and without it the request is refused. `failIfUnavailable` makes the run fail where there is no sandbox, instead of
// going on without one. Linux was not tried.
import path from 'path';
import type { GitLayout } from './codex-args';

/** Where the package managers keep what they download, under the home folder: an install in the worktree fails without them. */
const CACHES = ['.npm', '.cache', '.yarn', '.bun', '.pnpm-store', '.local/share/pnpm', 'Library/pnpm', 'Library/Caches', '.cargo', '.rustup', '.gradle', '.m2', '.nuget', 'go/pkg'];
/**
 * Credentials the commands of a builder have no use for; those of SSH, AWS and Google Cloud are closed by the CLI itself. An
 * `.npmrc` and `.gnupg` stay readable: an install from a private registry, and a commit signed with GPG, need them.
 */
const SECRETS = ['.config/gh', '.config/glab-cli', '.netrc', '.claude/.credentials.json'];

interface SandboxPlaces {
  /** The git data of the worktree; null when it is no worktree of a repository. */
  layout: GitLayout | null;
  /** The home folder of the user, and the temporary folder as it really is. */
  home: string;
  tmp: string;
  /** The socket of the SSH agent, when a commit may be signed through it. */
  agentSocket: string | undefined;
}

/** The value of `--settings` for a sandboxed builder. */
function sandboxSettings({ layout, home, tmp, agentSocket }: SandboxPlaces): string {
  const git =
    layout === null
      ? { writes: [], closed: [], key: [] }
      : {
          writes: [layout.commonDir],
          closed: [path.join(layout.commonDir, 'hooks'), path.join(layout.commonDir, 'config')],
          key: layout.signingKey === '' ? [] : [layout.signingKey, `${layout.signingKey}.pub`],
        };
  const inHome = (names: readonly string[]): string[] => names.map((name) => path.join(home, name));
  return JSON.stringify({
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
      filesystem: { allowWrite: [...git.writes, tmp, ...inHome(CACHES)], denyWrite: git.closed, denyRead: inHome(SECRETS), allowRead: git.key },
      network: { allowedDomains: ['*'], allowLocalBinding: true, ...(agentSocket ? { allowUnixSockets: [agentSocket] } : {}) },
    },
  });
}

export { sandboxSettings };
