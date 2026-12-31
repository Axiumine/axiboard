// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Gives a fresh worktree the installed packages of the checkout, so that its tests run. What an install points back at
// the checkout's own code (a workspace package, an editable install, Composer's autoload) is pointed at the worktree,
// or refused: else the tests would run the code of the folder, not the code of the worktree.
import type { Dirent } from 'node:fs';
import fs from 'node:fs';
import path from 'node:path';
import { isInside } from '../real-path';

const BORROWED = ['node_modules', '.venv', 'venv', 'vendor'];
const PYTHON_POINTERS = /(?:\.pth|\.egg-link)$|^__editable__.*\.py$/;

/** The packages cannot be borrowed without running the code of the checkout. */
export class CannotBorrow extends Error {}

interface Borrowing {
  root: string;
  tree: string;
  /** The links made, to take away before the worktree goes. */
  links: string[];
  /** The folders whose packages are borrowed; it grows with the workspace packages that are met. */
  folders: Set<string>;
}

const entriesOf = async (folder: string): Promise<Dirent[]> => fs.promises.readdir(folder, { withFileTypes: true }).catch(() => []);

/** A folder of an install that holds links of its own: a scope, pnpm's store, its hoisted packages. */
const holdsLinks = (name: string): boolean => name.startsWith('@') || name === '.pnpm' || name === 'node_modules';

/** Where in the checkout's own code a link points, as a path from its top; null when it points at an installed package. */
async function codeAt({ root }: Borrowing, link: string): Promise<string | null> {
  const [top, real] = await Promise.all([fs.promises.realpath(root), fs.promises.realpath(link).catch(() => '')]);
  if (!real || !isInside(real, top)) return null;
  const from = path.relative(top, real);
  return from.split(path.sep).includes('node_modules') ? null : from;
}

async function pointsAtCode(borrowing: Borrowing, folder: string): Promise<boolean> {
  for (const entry of await entriesOf(folder)) {
    const at = path.join(folder, entry.name);
    if (entry.isSymbolicLink() && (await codeAt(borrowing, at)) !== null) return true;
    if (entry.isDirectory() && holdsLinks(entry.name) && (await pointsAtCode(borrowing, at))) return true;
  }
  return false;
}

async function linkTo({ links }: Borrowing, target: string, link: string): Promise<void> {
  const isFolder = await fs.promises.stat(target).then(
    (stat) => stat.isDirectory(),
    () => true,
  );
  await fs.promises.symlink(target, link, isFolder ? 'junction' : 'file');
  links.push(link);
}

/** An install made again in the worktree, a link for each package: those of the checkout's code point into the worktree. */
async function mirror(borrowing: Borrowing, source: string, made: string): Promise<void> {
  await fs.promises.mkdir(made, { recursive: true });
  for (const entry of await entriesOf(source)) {
    const at = path.join(source, entry.name);
    const to = path.join(made, entry.name);
    const code = entry.isSymbolicLink() ? await codeAt(borrowing, at) : null;
    if (code !== null) {
      borrowing.folders.add(code || '.');
      await linkTo(borrowing, path.join(borrowing.tree, code), to);
    } else if (entry.isDirectory() && holdsLinks(entry.name)) await mirror(borrowing, at, to);
    else await linkTo(borrowing, at, to);
  }
}

async function sitePackagesOf(venv: string): Promise<string[]> {
  const versions = await entriesOf(path.join(venv, 'lib'));
  return [path.join(venv, 'Lib', 'site-packages'), ...versions.map((one) => path.join(venv, 'lib', one.name, 'site-packages'))];
}

async function refuseEditable({ root }: Borrowing, venv: string): Promise<void> {
  for (const site of await sitePackagesOf(venv)) {
    for (const { name } of (await entriesOf(site)).filter((entry) => PYTHON_POINTERS.test(entry.name))) {
      const text = await fs.promises.readFile(path.join(site, name), 'utf8').catch(() => '');
      if (text.split('\n').some((line) => line.includes(root) && !line.includes(venv))) {
        throw new CannotBorrow('The Python environment has this folder installed in editable mode: the tests would run the code of your folder, not of the worktree.');
      }
    }
  }
}

async function borrowOne(borrowing: Borrowing, folder: string, name: string): Promise<void> {
  const source = path.join(borrowing.root, folder, name);
  const made = path.join(borrowing.tree, folder, name);
  if (!fs.existsSync(source) || fs.existsSync(made) || !fs.existsSync(path.dirname(made))) return;
  if (name === '.venv' || name === 'venv') await refuseEditable(borrowing, source);
  // Composer's autoload finds the code from where its own files really are: it must be a copy, not a link.
  if (name === 'vendor' && fs.existsSync(path.join(source, 'composer'))) await fs.promises.cp(source, made, { recursive: true, verbatimSymlinks: true });
  else if (name === 'node_modules' && (await pointsAtCode(borrowing, source))) await mirror(borrowing, source, made);
  else await linkTo(borrowing, source, made);
}

export async function removeLinks(links: readonly string[]): Promise<void> {
  for (const link of links) await fs.promises.rm(link, { force: true });
}

/**
 * Borrows the packages for the folders of `files` and those above them; `venv` is the Python environment the shell has
 * active. Answers the links made: take them away with `removeLinks` before the worktree is removed.
 */
export async function borrowPackages(root: string, tree: string, files: readonly string[], venv = ''): Promise<string[]> {
  const borrowing: Borrowing = { root, tree, links: [], folders: new Set(['.']) };
  for (const file of files) {
    for (let folder = path.dirname(file); folder !== '.'; folder = path.dirname(folder)) borrowing.folders.add(folder);
  }
  try {
    if (venv) await refuseEditable(borrowing, venv);
    for (const folder of borrowing.folders) {
      for (const name of BORROWED) await borrowOne(borrowing, folder, name);
    }
  } catch (err) {
    await removeLinks(borrowing.links);
    throw err;
  }
  return borrowing.links;
}

/** The packages borrowed once, when they are first needed, and given back at the end. */
export function lender(root: string, tree: string, files: readonly string[]) {
  let made: Promise<string[]> | undefined;
  return {
    async borrow(): Promise<void> {
      made ??= borrowPackages(root, tree, files);
      await made;
    },
    async giveBack(): Promise<void> {
      // A borrowing that failed took its links back itself.
      if (made) await removeLinks(await made.catch(() => []));
    },
  };
}
