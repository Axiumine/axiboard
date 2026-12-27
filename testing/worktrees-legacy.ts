// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The legacy worktrees view as the goldens of its changes panel and list load it: evaluated in the window after the
// helpers it reads by name. Without the legacy file those tests run against the goldens alone.
/// <reference types="node" />
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

export const GOLDENS = path.join(import.meta.dirname, 'golden/r7/__goldens__');
const LEGACY_DIR = path.join(import.meta.dirname, '../src/renderer/legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('./classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
export const hasLegacy = fs.existsSync(legacyOrClassic(LEGACY_DIR, 'project-worktrees-view.js')) && process.env.WORKTREES_GOLDENS_ONLY !== '1';

export const readLegacy = (file: string): string => fs.readFileSync(legacyOrClassic(LEGACY_DIR, file), 'utf8');

/** From the first `start` up to and including the first `end` after it. */
export function block(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  if (from < 0) throw new Error(`${start} not found`);
  const to = source.indexOf(end, from);
  return source.slice(from, to + end.length);
}

/** Evaluates the view, with the `helpers` files before it, and answers the object `members` writes. */
export function loadLegacyWorktrees(members: string, helpers: string[] = []): unknown {
  for (const file of ['session-config.js', 'repo-colors.js', 'repo-selection.js']) window.eval(readLegacy(file));
  const view = readLegacy('project-worktrees-view.js');
  const projects = readLegacy('projects-view.js');
  const program = [
    readLegacy('utils.js'),
    block(projects, 'const PICONS = {', '\n};\n'),
    block(projects, 'function pathBasename(', '\n}\n'),
    block(projects, 'function isPathInside(', '\n}\n'),
    ...helpers.map(readLegacy),
    view.slice(0, view.indexOf('// A worktree made outside the app')),
    `;window.__legacyWorktrees = ${members};`,
  ].join('\n');
  window.eval(program);
  return Reflect.get(window, '__legacyWorktrees') as unknown; // the global the eval'd script sets
}

/** The list's part of the view, with the session helpers as stand-ins; `members` are what goes on `window.__legacy`. */
export function loadLegacyList(members: readonly string[]): unknown {
  // The scripts that put themselves on window.
  for (const file of ['session-config.js', 'repo-colors.js', 'repo-selection.js']) window.eval(readLegacy(file));
  const view = readLegacy('project-worktrees-view.js');
  const projects = readLegacy('projects-view.js');
  // lexical declarations of one eval are not seen by the next: one program.
  const program = [
    readLegacy('utils.js'),
    block(projects, 'const PICONS = {', '\n};\n'),
    block(projects, 'function pathBasename(', '\n}\n'),
    block(projects, 'function isPathInside(', '\n}\n'),
    block(projects, 'function sessionTitle(', '\n}\n'),
    // sessionActivity and cliIcon read the live app's state: stand-ins that read what the fixture says.
    'function sessionActivity(session) { return session.fixtureActivity || ""; }',
    'function cliIcon(session, size) { return `<i data-cli="${session.runtime}" data-size="${size}"></i>`; }',
    readLegacy('git-repo-tabs.js'),
    // up to the focus listener and the module.exports block
    view.slice(0, view.indexOf('// A worktree made outside the app')),
    `;window.__legacy = { ${members.join(', ')}, setHome: (dir) => { wtHomeDir = dir; } };`,
  ].join('\n');
  window.eval(program);
  return Reflect.get(window, '__legacy') as unknown; // the global the eval'd script sets
}
