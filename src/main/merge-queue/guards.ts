// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two hooks that stop a direct push to the target branch and an agent's commit on it in the main checkout. git-mq
// writes them in the repository's own hooks folder. A hook that is there already is never replaced, and where
// core.hooksPath says to look elsewhere git would not run them: then there are none, and the user is told.

import fs from 'fs';
import path from 'path';
import type { RunProgram } from './git-mq-program';
import type { Repository } from './repositories';
import type { RunGit } from './worktree-git';

export interface GuardDeps {
  git: RunGit;
  run: RunProgram;
  /** Where the git-mq program is. */
  program: () => string | null;
}

const NAMES = ['pre-commit', 'pre-push'];
const MARKER = '# managed-by: git-mq';
const WITHOUT = 'Direct pushes and commits on the target branch are not stopped here.';

const read = (file: string): string | null => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);

/** The hook's own command only finds the program on the PATH: a git client of the desktop may not have its folder. */
function withPath(shim: string, program: string): string {
  const folder = `'${path.dirname(program).replaceAll("'", "'\\''")}'`;
  return shim.replace('\nexec ', () => `\nPATH="$PATH":${folder}\nexec `);
}

const hookFiles = (commonDir: string): { name: string; file: string; before: string | null }[] => NAMES.map((name) => {
  const file = path.join(commonDir, 'hooks', name);
  return { name, file, before: read(file) };
});

/** Why no hooks would be installed in this repository, or null when they would. */
export async function noGuards(git: RunGit, { root, commonDir }: Repository): Promise<string | null> {
  if ((await git(['config', '--get', 'core.hooksPath'], root)).code === 0) return `This repository keeps its hooks elsewhere (core.hooksPath). ${WITHOUT}`;
  const own = hookFiles(commonDir).some(({ before }) => before !== null && !before.includes(MARKER));
  return own ? `This repository has hooks of its own, which are left as they are. ${WITHOUT}` : null;
}

/** `hooks` are the ones written now, by name, to take back later. */
export async function installGuards(deps: GuardDeps, repository: Repository): Promise<{ hooks: Record<string, string>; warning: string | null }> {
  const none = await noGuards(deps.git, repository);
  if (none !== null) return { hooks: {}, warning: none };
  const { root, commonDir } = repository;
  const files = hookFiles(commonDir);
  const missing = files.filter(({ before }) => before === null);
  if (!missing.length) return { hooks: {}, warning: null };
  const { code } = await deps.run(['hook', 'install', '--json'], { cwd: root, timeoutMs: 30_000 });
  // The program writes both anew: one that was there, edited or not, gets its lines back.
  for (const { file, before } of files) if (before !== null) fs.writeFileSync(file, before);
  if (code !== 0) return { hooks: {}, warning: `The hooks could not be installed. ${WITHOUT}` };
  const program = deps.program();
  const hooks: Record<string, string> = {};
  for (const { name, file } of missing) {
    const written = read(file) ?? '';
    // Without a folder to add, the hook stays as written: never the current folder on its PATH.
    const shim = program ? withPath(written, program) : written;
    fs.writeFileSync(file, shim);
    hooks[name] = shim;
  }
  return { hooks, warning: null };
}

/** Removes the hooks that are still as they were written. */
export function removeGuards({ commonDir }: Repository, hooks: Record<string, string>): void {
  for (const [name, content] of Object.entries(hooks)) {
    const file = path.join(commonDir, 'hooks', name);
    if (NAMES.includes(name) && read(file) === content) fs.unlinkSync(file);
  }
}
