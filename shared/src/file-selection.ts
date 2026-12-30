// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// file-selection.js — ticking several files and folders in a Files tree and
// moving them to the Trash together: Select All / Deselect All / Invert over
// the rows the tree shows, which of the ticked entries to actually trash (a
// folder takes what is inside it), the question asked before, and what to
// forget afterwards.
//
// Paths are relative to the tree's root, as the listings give them.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { textOf } from './text-of';

type FolderEntry = { name: string; relativePath: string; type: string };

/** Past this many entries the question gives the count instead of the list. */
const LIST_MAX = 10;

/** Never opened by Expand All: they can hold more than anyone wants to scroll. */
const EXPAND_SKIP = new Set(['.git', '.svn', '.hg', 'CVS', 'node_modules']);

/** A path with / between its parts and none at its end (cut by hand: a pattern anchored at the end takes quadratic time). */
function norm(rel: string | null | undefined): string {
  const path = textOf(rel || '').replace(/\\/g, '/');
  let end = path.length;
  while (path[end - 1] === '/') end--;
  return path.slice(0, end);
}

/** Whether `rel` is `parent` or inside it. */
function isWithin(rel: string, parent: string): boolean {
  const a = norm(rel);
  const b = norm(parent);
  return a === b || a.startsWith(b + '/');
}

/** Every row the tree shows. */
function selectAll(visible: string[]): Set<string> {
  return new Set(visible);
}

/** The rows the tree shows that were not ticked; ticks on hidden rows go. */
function invertSelection(visible: string[], picked: Iterable<string, unknown, unknown>): Set<string> {
  const was = new Set(picked);
  return new Set(visible.filter((rel) => !was.has(rel)));
}

function togglePicked(picked: Iterable<string, unknown, unknown>, rel: string): Set<string> {
  const next = new Set(picked);
  if (next.has(rel)) next.delete(rel);
  else next.add(rel);
  return next;
}

/**
 * What to move to the Trash for these ticks: each once, and nothing that is
 * inside a ticked folder (the folder takes it along). Shallowest first.
 */
function topLevelPicks(rels: Iterable<string> | null | undefined): string[] {
  const unique = [...new Set([...(rels || [])].filter((rel) => typeof rel === 'string' && norm(rel)))];
  unique.sort((a, b) => norm(a).split('/').length - norm(b).split('/').length || norm(a).localeCompare(norm(b)));
  const kept: string[] = [];
  for (const rel of unique) {
    if (kept.some((parent) => isWithin(rel, parent))) continue;
    kept.push(rel);
  }
  return kept;
}

function countsText(folders: number, files: number): string {
  const parts: string[] = [];
  if (folders) parts.push(`${folders} folder${folders === 1 ? '' : 's'}`);
  if (files) parts.push(`${files} file${files === 1 ? '' : 's'}`);
  return parts.join(' and ');
}

/**
 * The question before moving entries ([{ rel, isDir }]) to the Trash: the
 * list of them up to ten, only how many past that. { title, detail, confirm }.
 */
function trashQuestion(entries: { rel: string; isDir: boolean }[] | null | undefined, { platform, max = LIST_MAX }: { platform?: string; max?: number } = {}): { title: string; detail: string; confirm: string } {
  const list = entries || [];
  const destination = platform === 'win32' ? 'Recycle Bin' : 'Trash';
  const folders = list.filter((entry) => entry.isDir).length;
  const files = list.length - folders;
  const name = (entry: { rel: string }) => norm(entry.rel).split('/').pop();
  const only = list.at(0);
  const title = only && list.length === 1 ? `Move “${name(only)}” to the ${destination}?` : `Move ${list.length} items to the ${destination}?`;
  const what = list.length <= max ? list.map((entry) => (entry.isDir ? `${norm(entry.rel)}/` : norm(entry.rel))).join('\n') : `${countsText(folders, files)}.`;
  const note = `${folders ? 'Folders go with everything in them. ' : ''}They can be restored from the ${destination}. Open previews of them will close; unsaved edits will be discarded.`;
  return { title, detail: `${what}\n\n${note}`, confirm: `Move to ${destination}` };
}

/** The paths left once `removed` went to the Trash, with everything inside them. */
function remapAfterTrash(rels: Iterable<string> | null | undefined, removed: Iterable<string> | null | undefined): string[] {
  const gone = [...(removed || [])];
  return [...(rels || [])].filter((rel) => rel && !gone.some((parent) => isWithin(rel, parent)));
}

/** The folders of some listings that Expand All opens, added to `out` until it holds `max`; returns those added. */
function takeFolders(listings: (FolderEntry[] | null | undefined)[], out: string[], max: number): string[] {
  const added: string[] = [];
  for (const entries of listings) {
    for (const entry of entries || []) {
      if (entry.type !== 'directory' || EXPAND_SKIP.has(entry.name)) continue;
      out.push(entry.relativePath);
      added.push(entry.relativePath);
      if (out.length >= max) return added;
    }
  }
  return added;
}

/**
 * Expand All: the folders of a tree, level by level, with `listDir(rel)`
 * giving a folder's entries ({ name, relativePath, type }). Stops at
 * `maxFolders` or `maxDepth` levels and leaves out version-control folders
 * and node_modules, so a big repository does not open thousands of rows.
 */
async function collectFolders(listDir: (rel: string) => Promise<FolderEntry[] | null | undefined> | FolderEntry[], { maxFolders = 200, maxDepth = 6 }: { maxFolders?: number; maxDepth?: number } = {}): Promise<string[]> {
  const out: string[] = [];
  let level = [''];
  for (let depth = 0; depth < maxDepth && level.length; depth++) {
    const listings = await Promise.all(level.map((rel) => Promise.resolve(listDir(rel)).catch(() => [])));
    level = takeFolders(listings, out, maxFolders);
    if (out.length >= maxFolders) break;
  }
  return out;
}

/** "2 could not be moved: a.txt (No longer exists), …" for the failures of a batch. */
function failuresText(failed: { rel: string; error: string }[] | null | undefined, max = 8): string {
  const list = failed || [];
  if (!list.length) return '';
  const lines = list.slice(0, max).map((item) => `${norm(item.rel)}: ${item.error}`);
  if (list.length > max) lines.push(`+ ${list.length - max} more`);
  return `${list.length} item${list.length === 1 ? '' : 's'} could not be moved:\n${lines.join('\n')}`;
}

export { LIST_MAX, isWithin, selectAll, invertSelection, togglePicked, topLevelPicks, trashQuestion, remapAfterTrash, failuresText, collectFolders };
