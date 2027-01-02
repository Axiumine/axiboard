// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files the chat mentions, to offer opening them: the plan Claude wrote in
// plan mode (ExitPlanMode carries its text and where it is saved), the file
// a tool read or changed, and paths in a message's `code` or links. The
// computer finds where a path is (locate-file) when one is tapped.

import { parseMarkdownLink } from '../markdown-links';

import { inputObject } from './tool-details';
import type { ChatItem } from './transcript';

// Kinds of file a path in `code` ends in. Without a slash or an extension
// from here, `code` is taken for code: `useState`, `/compact`, `0.0.0.0`.
const EXTENSIONS = new Set([
  'md',
  'mdx',
  'markdown',
  'txt',
  'rst',
  'json',
  'jsonc',
  'json5',
  'yaml',
  'yml',
  'toml',
  'ini',
  'cfg',
  'conf',
  'xml',
  'plist',
  'csv',
  'tsv',
  'log',
  'lock',
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'mts',
  'cts',
  'tsx',
  'vue',
  'svelte',
  'astro',
  'html',
  'htm',
  'css',
  'scss',
  'sass',
  'less',
  'py',
  'pyi',
  'rb',
  'go',
  'rs',
  'java',
  'kt',
  'kts',
  'swift',
  'm',
  'mm',
  'c',
  'h',
  'cc',
  'cpp',
  'hpp',
  'cs',
  'php',
  'lua',
  'r',
  'dart',
  'scala',
  'ex',
  'exs',
  'erl',
  'hs',
  'sql',
  'graphql',
  'gql',
  'proto',
  'sh',
  'bash',
  'zsh',
  'fish',
  'ps1',
  'gradle',
  'properties',
  'tf',
  'ipynb',
  'svg',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'pdf',
  'patch',
  'diff',
  'doc',
  'xls',
  'ppt',
]);
// The documents that open in Axiboard. Their names are often a person's, with blanks and accents: such a name is a path
// only set apart, in `code` or between quotes, as in running text nothing says where it starts.
const DOCUMENTS = ['pdf', 'docx', 'dotx', 'docm', 'xlsx', 'xltx', 'xlsm', 'pptx', 'ppsx', 'potx', 'pptm'];
for (const extension of DOCUMENTS) EXTENSIONS.add(extension);
const DOCUMENT_END = /\.(?:pdf|docx|dotx|docm|xlsx|xltx|xlsm|pptx|ppsx|potx|pptm)$/i;
/** What a document's name set apart may hold: nothing that HTML or a shell would read as more than a name. */
const DOCUMENT_NAME = /^[\p{L}\p{N}_(.~/][\p{L}\p{M}\p{N} _@.,~+()\-/]*$/u;

/** Whether a text set apart is a document's name or path, blanks and accents allowed. */
const isDocumentName = (ref: string): boolean => ref.length <= 400 && DOCUMENT_END.test(ref) && DOCUMENT_NAME.test(ref) && !ref.includes('//');
const NAMES = new Set(['Makefile', 'Dockerfile', 'Gemfile', 'Procfile', 'LICENSE']);

// "file.ts:12", "file.ts:12-30", "file.ts:12:5", "file.ts#L12-L30".
const LOCATION = /(?::\d+|:\d+[-:]\d+|#L\d+|#L\d+-L?\d+)$/;

/** The path without the line it points at. */
function stripLocation(ref: string): string {
  return ref.replace(LOCATION, '');
}

/** Whether `ref`, a text without its line, holds only what a path may, and is no longer than one. */
const mayBePath = (ref: string): boolean => !!ref && ref.length <= 400 && /^[\p{L}\p{M}\p{N}_@.~+\-/]+$/u.test(ref) && !ref.includes('//');

/** Whether `name` is a file's: a known name, a dotfile, or one with a known extension. */
function isFileName(name: string): boolean {
  if (NAMES.has(name)) return true;
  // A dotfile: .env, .gitignore.
  if (/^\.\w[\w.-]*$/.test(name)) return true;
  const ext = /\.([A-Za-z0-9]+)$/.exec(name)?.[1];
  return !!ext && EXTENSIONS.has(ext.toLowerCase()) && /^[\p{L}\p{N}_@+-]/u.test(name);
}

/** Whether `code` in a message reads as a path to a file: `src/app.ts:12`, `~/.zshrc`, `package.json`. */
function looksLikePath(text: string): boolean {
  const ref = stripLocation(text.trim());
  if (isDocumentName(ref)) return true;
  if (!mayBePath(ref)) return false;
  const name = ref.split('/').pop() || '';
  if (!name || name === '.' || name === '..') return false;
  // Spelled as a path: home, relative to here, or absolute with a folder in it.
  if (/^(?:~|\.{1,2})\//.test(ref)) return true;
  return (ref.startsWith('/') && ref.indexOf('/', 1) > 0) || isFileName(name);
}

/** A path among the words of a text (see pathsInText). */
export type TextPath = { path: string };

// The punctuation that may close around a path in a sentence.
const CLOSING = new Set(`)]"'»”’>.,;:!?`);

/** `word` without the punctuation it ends in, looked at from its end so that the time grows with its length only. */
function withoutClosing(word: string): string {
  let end = word.length;
  while (end > 0 && CLOSING.has(word.charAt(end - 1))) end--;
  return word.slice(0, end);
}

// A run of words, or what stands between quotes, which may be a document's name with blanks in it.
const PIECES = /(?<open>["“«])(?<quoted>[^"“”«»\n]{1,200})["”»]|\S+/g;

/** The path a piece of a text names, and where in the piece it starts; null when it names none. */
function pathIn(piece: string, quoted: string | undefined): { path: string; at: number } | null {
  if (quoted !== undefined) return isDocumentName(stripLocation(quoted)) ? { path: quoted, at: 1 } : null;
  const opened = piece.replace(/^[(["'«“‘<]*/, '');
  const path = withoutClosing(opened);
  // A word alone is never a name with blanks.
  return path && looksLikePath(path) ? { path, at: piece.length - opened.length } : null;
}

/** The pieces of a text, a quoted one that names no document taken word by word. */
function piecesOf(text: string): { piece: string; quoted: string | undefined; index: number }[] {
  return [...text.matchAll(PIECES)].flatMap((match) => {
    const quoted = match.groups?.['quoted'];
    if (quoted === undefined || isDocumentName(stripLocation(quoted))) return [{ piece: match[0], quoted, index: match.index }];
    return [...match[0].matchAll(/\S+/g)].map((word) => ({ piece: word[0], quoted: undefined, index: match.index + word.index }));
  });
}

/**
 * Plain text cut into the paths to files it names (as looksLikePath reads
 * them) and the text around them, the punctuation next to a path left as
 * text: "See src/app.ts:12." gives ['See ', { path: 'src/app.ts:12' }, '.'].
 */
function pathsInText(text: string): (string | TextPath)[] {
  const parts: (string | TextPath)[] = [];
  let from = 0;
  for (const { piece, quoted, index } of piecesOf(text)) {
    const found = pathIn(piece, quoted);
    if (!found) continue;
    const start = index + found.at;
    if (start > from) parts.push(text.slice(from, start));
    parts.push({ path: found.path });
    from = start + found.path.length;
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

/** The path a markdown link points at on the computer, or null for a web or mail link or a section. */
function localLinkPath(url: string): string | null {
  const link = parseMarkdownLink(url);
  return link.kind === 'file' ? stripLocation(link.path) || null : null;
}

/** The file a tool read or changed, from its input. */
function toolFilePath(name: string, input: unknown): string | null {
  const value = inputObject(input);
  if (!value) return null;
  const path = value.file_path ?? value.notebook_path ?? (name === 'read_file' || name === 'view_image' ? value.path : undefined);
  return typeof path === 'string' && path ? path : null;
}

/** Whether a path a tool names is spelled as a folder (a trailing slash), not a file: its open button then says so. */
function isFolderPath(path: string): boolean {
  return /[\\/]$/.test(stripLocation(path.trim()));
}

/** A plan Claude wrote in plan mode: its markdown, where it is saved, and its title. */
export type PlanRef = { text: string; file: string | null; title: string };

/** The first heading of a plan, or its first line. */
function planTitle(text: string): string {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const heading = lines.find((line) => /^#\s/.test(line)) ?? lines[0] ?? '';
  const title = heading.replace(/^#+\s*/, '').trim();
  return title.length > 200 ? `${title.slice(0, 200)}…` : title;
}

/** A field of a tool's input as text, '' when it holds none. */
function textField(value: Record<string, unknown> | null, name: string): string {
  const field = value?.[name];
  return typeof field === 'string' ? field : '';
}

/** The plan an ExitPlanMode call put up for approval, or null for any other item. */
function planOf(item: ChatItem): PlanRef | null {
  if (item.kind !== 'tool' || item.name !== 'ExitPlanMode') return null;
  const value = inputObject(item.input);
  const text = textField(value, 'plan');
  const file = textField(value, 'planFilePath') || null;
  if (!text.trim() && !file) return null;
  const name = file?.split('/').pop()?.replace(/\.md$/i, '');
  return { text, file, title: planTitle(text) || name || 'Plan' };
}

/** A path with the home folder as ~: /Users/me/.claude/plans/x.md reads ~/.claude/plans/x.md. */
function homeShort(path: string): string {
  return path.replace(/^\/(?:Users|home)\/[^/]+(?=\/)/, '~');
}

export { stripLocation, looksLikePath, isDocumentName, pathsInText, localLinkPath, toolFilePath, isFolderPath, planTitle, planOf, homeShort };
