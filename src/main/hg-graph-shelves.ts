// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-graph-shelves.ts — the shelves of a repository as the History's stashes. `hg shelve --list` prints only
// for people, so they are read from .hg/shelved: each has a patch in hg's export format (the one `hg import`
// reads), with its node and parent, and a bundle that holds the commit, which the repository may not.

import fs from 'fs';
import path from 'path';
import { HEX_RE, NULL_NODE, isoDate } from './hg-graph-rev';
import type { GraphStash } from './git-graph-service';

/** A shelve as a stash: `ref`, what it is asked by, is its name. */
interface HgStash extends GraphStash {
  ref: string;
}

interface Shelf {
  stash: HgStash;
  written: number;
  bundle: string | null;
}

/** The header and the message are at the start of the patch: the diff after them is not read. */
const HEAD_BYTES = 64 * 1024;
const PATCH = '.patch';
/** A line of the patch's header; the message, which may start with "#" too, comes after the last one. */
const HEADER_RE = /^# (HG changeset patch$|User |Date | {5}|Branch |Node ID |Parent |EXP-)/;

interface Header {
  node: string;
  parent: string;
  branch: string;
  date: string;
  message: string;
}

/** The header's fields that are read, each as it is met first (a merge has two parents: the first counts). */
function headerFields(lines: readonly string[]): Map<string, string> {
  const fields = new Map<string, string>();
  for (const line of lines) {
    const [, key = '', value = ''] = /^# (Date|Branch|Node ID|Parent) ([^\n]*)$/.exec(line) ?? [];
    if (key && !fields.has(key)) fields.set(key, value.trim());
  }
  return fields;
}

/** "seconds offset", as hg writes a date in a patch. */
function patchDate(text: string): string {
  const [seconds = 0, west = 0] = text.split(' ').map(Number);
  return isoDate(seconds, west);
}

function parsePatch(text: string): Header | null {
  const lines = text.split('\n');
  const body = lines.findIndex((line) => !HEADER_RE.test(line));
  const after = body < 0 ? lines.length : body;
  const fields = headerFields(lines.slice(0, after));
  const node = fields.get('Node ID') ?? '';
  if (!HEX_RE.test(node)) return null;
  const end = lines.findIndex((line) => line.startsWith('diff --git '));
  return {
    node,
    parent: fields.get('Parent') ?? NULL_NODE,
    branch: fields.get('Branch') ?? 'default',
    date: patchDate(fields.get('Date') ?? ''),
    message: lines
      .slice(after, end < 0 ? lines.length : end)
      .join('\n')
      .trim(),
  };
}

async function readHead(file: string): Promise<{ text: string; written: number }> {
  const handle = await fs.promises.open(file, 'r');
  try {
    const { mtimeMs } = await handle.stat();
    const { bytesRead, buffer } = await handle.read(Buffer.alloc(HEAD_BYTES), 0, HEAD_BYTES, 0);
    return { text: buffer.toString('utf8', 0, bytesRead), written: mtimeMs };
  } finally {
    await handle.close();
  }
}

async function readShelf(folder: string, name: string): Promise<Shelf[]> {
  const { text, written } = await readHead(path.join(folder, `${name}${PATCH}`));
  const header = parsePatch(text);
  if (!header) return [];
  const bundle = path.join(folder, `${name}.hg`);
  const stash: HgStash = {
    ref: name,
    hash: header.node,
    index: null,
    branch: header.branch,
    message: header.message,
    date: header.date,
    baseCommitHash: header.parent === NULL_NODE ? null : header.parent,
  };
  return [{ stash, written, bundle: fs.existsSync(bundle) ? bundle : null }];
}

/** The shelves, the newest first, as `hg shelve --list` orders them. */
async function readShelves(root: string): Promise<Shelf[]> {
  const folder = path.join(root, '.hg', 'shelved');
  let files: string[];
  try {
    files = await fs.promises.readdir(folder);
  } catch {
    return [];
  }
  const names = files.filter((file) => file.endsWith(PATCH)).map((file) => file.slice(0, -PATCH.length));
  const shelves = (await Promise.all(names.map((name) => readShelf(folder, name)))).flat();
  return shelves.sort((a, b) => b.written - a.written);
}

async function listShelves(root: string): Promise<HgStash[]> {
  return (await readShelves(root)).map((shelf, index) => ({ ...shelf.stash, index }));
}

/** The options that let hg read a shelved commit, when one of `revisions` is one (or its parent, `hash^`). */
async function shelfArgs(root: string, revisions: readonly unknown[]): Promise<string[]> {
  const hashes = revisions.map((rev) => String(rev).replace(/\^$/, '').toLowerCase()).filter((rev) => HEX_RE.test(rev));
  if (!hashes.length) return [];
  const shelf = (await readShelves(root)).find((one) => hashes.some((hash) => one.stash.hash.startsWith(hash)));
  if (!shelf) return [];
  return shelf.bundle ? [`--repository=${shelf.bundle}`, '--hidden'] : ['--hidden'];
}

export { listShelves, shelfArgs };
export type { HgStash };
