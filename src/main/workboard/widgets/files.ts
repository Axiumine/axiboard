// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The widgets that show a file, on the computer. The file is in the project's folder or in one attached to it, and nowhere
// else; agents do not write the files that say how agents work, nor the user's own note.
import fs from 'fs';
import { matchFiles } from '../../../../shared/src/quick-open-match';
import { projectPath } from '../../../../shared/src/workboard/paths';
import { withTask } from '../../../../shared/src/workboard/tasks';
import type { FileAbout, MarkdownRead, MarkdownSaved, WidgetChoice } from '../../../../shared/src/workboard/widgets/requests';
import { textOf, type WidgetData } from '../../../../shared/src/workboard/widgets/widget';
import { codeOf } from '../../../common/unknown-values';
import { resolveProjectEntry } from '../../project-files';
import { keepLineEnds } from '../../text-line-ends';
import { createFile, readFile, replaceFile, rewriteFile, type Replaced } from '../files';
import { WorkboardError } from '../error';
import type { Fields, MadeWidget, WidgetPart, WidgetPlace } from './part';

const MOST_BYTES = 2 * 1024 * 1024;
const SHOWN = 50;
const MARKDOWN = /\.(?:md|mdx|markdown)$/i;
/** Written by the user, or read by every agent as its instructions. */
const NOT_FOR_AGENTS = new Set(['note.md', 'claude.md', 'agents.md', 'memory.md', 'gemini.md']);

/** The folder a widget's file is in: the project's, or one that is still attached to it. */
export function rootOf({ project, folders }: WidgetPlace, data: WidgetData): string {
  const root = textOf(data, 'root');
  if (!root) return project.root;
  return folders.find((folder) => folder === root) ?? fail('This folder is no longer attached to the project.');
}
function fail(message: string): never {
  throw new WorkboardError(message);
}

const isGone = (err: unknown): boolean => codeOf(err) === 'ENOENT' || codeOf(err) === 'ENOTDIR';
/** What `read` gives; null when the file is not there. */
export function orNull<T>(read: () => T): T | null {
  try {
    return read();
  } catch (err) {
    if (isGone(err)) return null;
    throw err;
  }
}
const MISSING = { missing: true } as const;

function readMarkdown(place: WidgetPlace, data: WidgetData): MarkdownRead {
  const found = orNull(() => readFile(rootOf(place, data), textOf(data, 'path'), MOST_BYTES));
  return found ? { text: found.bytes.toString('utf8'), version: found.version } : MISSING;
}

function mayWrite({ by }: WidgetPlace, path: string): void {
  const name = path.split(/[\\/]/).at(-1)?.toLowerCase() ?? '';
  if (by.session !== null && NOT_FOR_AGENTS.has(name)) fail(`${name} is not written from a board.`);
}

/** The text after an action: the whole of it, or with a box ticked. */
function textAfter(before: string, action: Fields): string {
  const { text, tick } = action;
  if (typeof text === 'string') return keepLineEnds(before, text);
  const { at, of, isDone } = Object(tick) as Partial<Record<'at' | 'of' | 'isDone', unknown>>;
  const ticked = typeof at === 'number' && typeof of === 'number' && typeof isDone === 'boolean' ? withTask(before, { at, of, isDone }) : null;
  return ticked ?? fail('This box is no longer in the document.');
}

function changeMarkdown(place: WidgetPlace, data: WidgetData, action: Fields): MarkdownSaved {
  const path = textOf(data, 'path');
  const root = rootOf(place, data);
  const { version } = action;
  mayWrite(place, path);
  if (typeof version !== 'string') return fail('Say which version of the document was read.');
  const now = readFile(root, path, MOST_BYTES);
  if (now.version !== version) return { changed: true, version: now.version };
  const written = rewriteFile(root, path, textAfter(now.bytes.toString('utf8'), action), version);
  return written.ok ? { saved: true, version: written.version } : { changed: true, version: written.version };
}

/** The file that `path` and `root` name, once it is there. */
export function chosen(place: WidgetPlace, { path, root }: Fields): WidgetData {
  const data = { path, ...(typeof root === 'string' && root && { root }) };
  const wrong = projectPath(path, 'path');
  if (wrong) fail(wrong);
  return orNull(() => resolveProjectEntry(rootOf(place, data), textOf(data, 'path'))) ? data : fail(`There is no file ${textOf(data, 'path')}.`);
}

function rewriteMarkdown(place: WidgetPlace, data: WidgetData, { text, version }: Fields): Replaced {
  const path = textOf(data, 'path');
  const root = rootOf(place, data);
  mayWrite(place, path);
  if (typeof version !== 'string') return fail('Say which "version" of the document you read.');
  if (typeof text !== 'string' || Buffer.byteLength(text) > MOST_BYTES) return fail('"text" must be the whole new text of the document.');
  const before = readFile(root, path, MOST_BYTES).bytes.toString('utf8');
  return replaceFile(root, path, keepLineEnds(before, text), version);
}

function makeMarkdown(place: WidgetPlace, fields: Fields): MadeWidget {
  const { name, text } = fields;
  if (fields['path'] !== undefined) return text === undefined ? { data: chosen(place, fields) } : fail('Give "path" for a document that is there, or "name" and "text" for a new one, not both.');
  if (typeof text === 'string' && Buffer.byteLength(text) > MOST_BYTES) return fail('The text is too long for a document.');
  const base = typeof name === 'string' ? name.replace(MARKDOWN, '') : '';
  const file = createFile(place.project.root, { folder: 'documents', name: base, ext: '.md', bytes: typeof text === 'string' ? text : '' });
  return { data: { path: file }, file };
}

export async function listFiles(place: WidgetPlace, query: string, isWanted: (path: string) => boolean): Promise<WidgetChoice[]> {
  const roots = [place.project.root, ...place.folders];
  const read = await place.listFiles(roots);
  const files = read.flatMap(({ folder, files: names }) => names.filter(isWanted).map((rel) => ({ folder, rel })));
  return matchFiles(files, query, SHOWN).map(({ folder, rel }) => ({ label: rel.split('/').at(-1) ?? rel, hint: rel, data: { path: rel, ...(folder !== place.project.root && { root: folder }) } }));
}

export const markdownPart: WidgetPart = {
  read: readMarkdown,
  act: changeMarkdown,
  make: makeMarkdown,
  rewrite: rewriteMarkdown,
  list: (place, query) => listFiles(place, query, (path) => MARKDOWN.test(path)),
};

function aboutFile(place: WidgetPlace, data: WidgetData): FileAbout {
  const stat = orNull(() => fs.statSync(resolveProjectEntry(rootOf(place, data), textOf(data, 'path')).resolved));
  return stat ? { size: stat.size, modified: stat.mtimeMs } : MISSING;
}

export const filePart: WidgetPart = {
  read: aboutFile,
  make: (place, fields) => ({ data: chosen(place, fields) }),
  list: (place, query) => listFiles(place, query, () => true),
};
