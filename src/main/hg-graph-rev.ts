// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-graph-rev.ts — the values the Mercurial History gets from the page or from hg, checked and put in one shape.

import path from 'path';
import { assertHgArg, revsetName } from './hg-exec';
import { hgRootOf } from './hg-status';

const HEX_RE = /^[0-9a-f]{4,40}$/i;
const NULL_NODE = '0'.repeat(40);

/** The repository of a folder; a folder with none goes to hg as it is, and hg says what is wrong. */
function rootOf(dir: string): string {
  return hgRootOf(dir) ?? dir;
}

function assertHash(value: unknown, label: string): string {
  const hash = assertHgArg(value, label);
  if (!HEX_RE.test(hash)) throw new Error(`${label}: '${hash}' is not a valid commit hash`);
  return hash.toLowerCase();
}

/**
 * The revset of one revision of the page: a hash, a hash with `^` (its first parent), HEAD (the working
 * directory's parent), or else the name of a bookmark, a tag or a branch. Never free revset text.
 */
function hgRevset(value: unknown, label: string): string {
  const rev = assertHgArg(value, label);
  if (rev === 'HEAD') return '.';
  const parent = rev.endsWith('^');
  const base = parent ? rev.slice(0, -1) : rev;
  if (HEX_RE.test(base)) {
    const id = `id("${base.toLowerCase()}")`;
    return parent ? `p1(${id})` : id;
  }
  const name = revsetName(rev);
  return `first(present(bookmark(${name})) or present(tag(${name})) or max(present(branch(${name}))))`;
}

/** A file of the repository, as the page names it: from the root, never out of it. */
function safeRelative(root: string, relPath: unknown): { absolute: string; relative: string } {
  if (typeof relPath !== 'string' || !relPath) throw new Error('path is required');
  const absolute = path.resolve(root, relPath.replace(/\\/g, '/'));
  const relative = path.relative(root, absolute);
  if (!relative || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('path is outside the repository');
  }
  return { absolute, relative: relative.split(path.sep).join('/') };
}

/** "Name <email>" as its two parts; what has no address is a name. */
function splitUser(user: string): { name: string; email: string } {
  const open = user.lastIndexOf('<');
  if (open >= 0 && user.endsWith('>')) return { name: user.slice(0, open).trim(), email: user.slice(open + 1, -1).trim() };
  const text = user.trim();
  return { name: text, email: text.includes('@') && !text.includes(' ') ? text : '' };
}

/** hg's "seconds offset" date (the offset in seconds west of UTC) as the strict ISO form git gives. */
function isoDate(seconds: number, west: number): string {
  const local = new Date((Math.floor(seconds) - west) * 1000).toISOString().slice(0, 19);
  const minutes = Math.abs(west) / 60;
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${local}${west > 0 ? '-' : '+'}${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

export { HEX_RE, NULL_NODE, rootOf, assertHash, hgRevset, safeRelative, splitUser, isoDate };
