#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/*
 * The checks of server/ (Axiboard Server), an app of its own on a Node of its own: its packages, its ESLint, its tests.
 * scripts/hooks.ts runs it.
 *
 *   node scripts/check-server.ts        what the pre-push hook runs: its typecheck, lint, type coverage, tests and
 *                                       coverage, when the pushed commits change it, shared/ (the modules it takes), or
 *                                       src/main/, src/workers/ or src/common/ (the engine it runs), or what else it
 *                                       takes from the root (REACHES). git gives the hook one line per ref:
 *                                       <local ref> <local sha> <remote ref> <remote sha>. With --no-slow, the
 *                                       typecheck and the type coverage alone (AXIBOARD_SKIP_SLOW_CHECKS, hooks.ts)
 *   node scripts/check-server.ts --all  what `npm run check` runs: the same, whatever changed
 *
 * The checks run on the Node of server/node-version.json, which server/scripts/fetch-node.mjs downloads once: the hook
 * itself runs on the Node of the rest of the repository. On another system than Linux, or without the packages of
 * server/ (`npm ci` in it), it checks nothing and says so: whoever works on the desktop app alone does not need them.
 * A push that changes server/ itself fails without them. The release always checks it (.github/workflows/release.yml).
 *
 * Exit 0: all passed, or nothing to check. 1: a check failed. 77: it should have checked and could not (hooks.ts
 * writes `skip`).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reaches } from './check-companion.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** What server/ is made of: itself, the modules and the engine it takes, and what else of the root its build reads. */
const REACHES = [/^(?:server|shared|templates)\//, /^src\/(?:main|workers|common)\//, /^(?:tsconfig\.base\.json|agent-guard\.js|btw-hook\.js)$/, /^scripts\/(?:third-party-|after-pack|git-mq|licenses\/)/, /^testing\/hang-guard\.cjs$/];
const ITSELF = /^server\//;
const SKIPPED = 77;
/** In the order they run; `slow` ones are left out with --no-slow. */
const CHECKS = [
  { name: 'typecheck', slow: false },
  { name: 'type-coverage', slow: false },
  { name: 'lint', slow: true },
  { name: 'test:coverage', slow: true },
] as const;
/** What a check may write before its output is cut: the tests of a whole app are long. */
const MOST_OUTPUT = 64 * 1024 * 1024;

interface Context {
  readonly root: string;
  /** What git gave the hook on its standard input. */
  readonly refs: () => string;
  readonly write: (text: string) => void;
  readonly platform: NodeJS.Platform;
  readonly env: NodeJS.ProcessEnv;
}

const DEFAULTS: Context = {
  root: ROOT,
  refs: () => readFileSync(0, 'utf8'),
  write: (text) => {
    process.stdout.write(text);
  },
  platform: process.platform,
  env: process.env,
};

/** The folder of the Node of server/, or null after saying why there is none. */
function nodeFolder({ root, env, write }: Context): string | null {
  const fetched = spawnSync(process.execPath, [join(root, 'server', 'scripts', 'fetch-node.mjs')], { cwd: root, env, encoding: 'utf8' });
  if (fetched.status === 0) return fetched.stdout.trim();
  write(`${fetched.stderr}server/: the Node of server/node-version.json cannot be had.\n`);
  return null;
}

/**
 * Runs npm's `names` in server/ on its own Node, every one of them: a push takes minutes, and one that fails tells all
 * it can. What the failed ones wrote, or ''.
 */
function failures(root: string, folder: string, env: NodeJS.ProcessEnv, names: readonly string[]): string {
  const bin = join(folder, 'bin');
  const own = { ...env, PATH: `${bin}${delimiter}${env.PATH ?? ''}` };
  return names
    .map((name) => {
      const run = spawnSync(join(bin, 'npm'), ['run', '--silent', name], { cwd: join(root, 'server'), env: own, encoding: 'utf8', maxBuffer: MOST_OUTPUT });
      const said = `${run.stdout}${run.stderr}`.trimEnd();
      return run.status === 0 ? '' : `${said}\nserver/: npm run ${name} failed.\n`;
    })
    .join('');
}

/** Why server/ cannot be checked on this computer, and the exit status for it, or null. */
function whyNot({ root, platform }: Context, changesIt: boolean): { readonly status: number; readonly text: string } | null {
  if (platform !== 'linux') return { status: SKIPPED, text: 'server/ is checked on Linux only: it runs nowhere else. The release checks it.\n' };
  if (existsSync(join(root, 'server', 'node_modules'))) return null;
  return { status: changesIt ? 1 : SKIPPED, text: 'server/ is not checked here: run npm ci in it first, with the Node of server/node-version.json. The release checks it.\n' };
}

function main(argv: readonly string[], given: Partial<Context> = {}): number {
  const context = { ...DEFAULTS, ...given };
  const { root, refs, write, env } = context;
  const all = argv.includes('--all');
  const pushed = all ? '' : refs();
  if (!all && !reaches(root, pushed, { test: (file) => REACHES.some((pattern) => pattern.test(file)) })) return 0;
  const reason = whyNot(context, reaches(root, pushed, ITSELF));
  if (reason !== null) {
    write(reason.text);
    return reason.status;
  }
  const folder = nodeFolder(context);
  if (folder === null) return 1;
  const names = CHECKS.filter(({ slow }) => !slow || !argv.includes('--no-slow')).map(({ name }) => name);
  const failed = failures(root, folder, env, names);
  if (failed !== '') write(failed);
  return failed === '' ? 0 : 1;
}

export { main };

const entry = process.argv.at(1);
if (entry !== undefined && realpathSync(entry) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
