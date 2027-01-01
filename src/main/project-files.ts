// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { mapLimit } from './disk-usage';
import { createPreviewAssetUrl } from './preview-assets';
import { codeOf } from '../common/unknown-values';

/** The Electron shell calls the file actions use. */
interface OpenPathShell {
  openPath(filePath: string): Promise<string> | string;
}

export type PreviewType = 'image' | 'pdf' | 'pptx' | 'html' | 'text';

export interface ProjectEntry {
  name: string;
  relativePath: string;
  type: 'directory' | 'file' | 'other';
  size: number;
  viewable: boolean;
  previewType: PreviewType | null;
}

export interface PreviewFileResult {
  filePath: string;
  previewType: PreviewType;
  fileUrl: string;
  previewUrl?: string;
  mimeType?: string | undefined;
  base64?: string;
  content?: string;
  version?: string;
}

interface PreviewOptions {
  withVersion?: boolean;
}

const fsp = fs.promises;

export const MAX_PREVIEW_BYTES = 2 * 1024 * 1024;
export const MAX_MEDIA_PREVIEW_BYTES = 32 * 1024 * 1024;
const IMAGE_MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
};

// nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- a content version, to see that a file changed: not a security use
export const sha1Hex = (bytes: Buffer): string => crypto.createHash('sha1').update(bytes).digest('hex'); // eslint-disable-line sonarjs/hashing -- a content version, to see that a file changed: not a security use

export function previewType(filePath: string): PreviewType {
  const ext = path.extname(filePath).toLowerCase();
  if (IMAGE_MIME_TYPES[ext]) return 'image';
  if (ext === '.pdf') return 'pdf';
  if (ext === '.pptx') return 'pptx';
  if (ext === '.html' || ext === '.htm') return 'html';
  return 'text';
}

function previewLimit(filePath: string): number {
  return ['image', 'pdf', 'pptx'].includes(previewType(filePath)) ? MAX_MEDIA_PREVIEW_BYTES : MAX_PREVIEW_BYTES;
}
export const BINARY_EXTENSIONS = new Set([
  '.7z',
  '.a',
  '.avi',
  '.bin',
  '.bmp',
  '.class',
  '.db',
  '.dmg',
  '.dll',
  '.doc',
  '.docx',
  '.dylib',
  '.eot',
  '.exe',
  '.gif',
  '.gz',
  '.ico',
  '.jar',
  '.jpeg',
  '.jpg',
  '.mov',
  '.mp3',
  '.mp4',
  '.o',
  '.otf',
  '.pdf',
  '.png',
  '.ppt',
  '.pptx',
  '.pyc',
  '.rar',
  '.so',
  '.sqlite',
  '.sqlite3',
  '.tar',
  '.tiff',
  '.ttf',
  '.wav',
  '.webm',
  '.webp',
  '.woff',
  '.woff2',
  '.xls',
  '.xlsx',
  '.xz',
  '.zip',
]);

function isWithinRoot(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
}

export function resolveProjectEntry(projectPath: string, relativePath: string = ''): { root: string; resolved: string } {
  if (typeof projectPath !== 'string' || !path.isAbsolute(projectPath)) {
    throw new Error('Project path must be absolute');
  }
  if (typeof relativePath !== 'string' || path.isAbsolute(relativePath)) {
    throw new Error('Invalid project-relative path');
  }

  const root = fs.realpathSync(projectPath);
  const candidate = path.resolve(root, relativePath);
  if (!isWithinRoot(root, candidate)) {
    throw new Error('Path is outside the project folder');
  }
  const resolved = fs.realpathSync(candidate);
  if (!isWithinRoot(root, resolved)) {
    throw new Error('Path is outside the project folder');
  }
  return { root, resolved };
}

/** How many bytes at the start of a text file are looked at for a NUL, which a text does not have. */
const SAMPLE_BYTES = 8192;

/** How many entries of a folder are looked at at once. */
const LIST_AT_ONCE = 8;

/** What the name and the stat say of whether a file can be previewed: true or false, or null when its first bytes must be read to know. */
function viewableBy(filePath: string, stat: fs.Stats): boolean | null {
  if (!stat.isFile() || stat.size > previewLimit(filePath)) return false;
  if (['image', 'pdf', 'pptx'].includes(previewType(filePath))) return true;
  if (BINARY_EXTENSIONS.has(path.extname(filePath).toLowerCase())) return false;
  return stat.size ? null : true;
}

export function isViewableFile(filePath: string, stat: fs.Stats): boolean {
  const known = viewableBy(filePath, stat);
  if (known !== null) return known;
  const sample = Buffer.allocUnsafe(Math.min(stat.size, SAMPLE_BYTES));
  const fd = fs.openSync(filePath, 'r');
  try {
    fs.readSync(fd, sample, 0, sample.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  return !sample.includes(0);
}

/** isViewableFile without stopping the app while the start of the file is read. */
export async function isViewableFileAsync(filePath: string, stat: fs.Stats): Promise<boolean> {
  const known = viewableBy(filePath, stat);
  if (known !== null) return known;
  const sample = Buffer.allocUnsafe(Math.min(stat.size, SAMPLE_BYTES));
  const handle = await fsp.open(filePath, 'r');
  try {
    await handle.read(sample, 0, sample.length, 0);
  } finally {
    await handle.close();
  }
  return !sample.includes(0);
}

function entryType(stat: fs.Stats): ProjectEntry['type'] {
  if (stat.isDirectory()) return 'directory';
  return stat.isFile() ? 'file' : 'other';
}

/** One entry of a folder, or null when it went away since the folder was read, as a program's temporary files do. */
async function entryOf(root: string, resolved: string, dirent: fs.Dirent): Promise<ProjectEntry | null> {
  const absolutePath = path.join(resolved, dirent.name);
  const stat = await fsp.lstat(absolutePath).catch((err: unknown) => {
    if (codeOf(err) === 'ENOENT') return null;
    throw err;
  });
  if (!stat) return null;
  const type = entryType(stat);
  let viewable = false;
  if (type === 'file') {
    try {
      viewable = await isViewableFileAsync(absolutePath, stat);
    } catch {
      /* a file that cannot be read is not one to preview */
    }
  }
  return {
    name: dirent.name,
    relativePath: path.relative(root, absolutePath),
    type,
    size: stat.size,
    viewable,
    previewType: viewable ? previewType(absolutePath) : null,
  };
}

/** The entries of a folder, folders first, then by name; a few are looked at at once, and the app keeps answering meanwhile. */
export async function listProjectDirectory(projectPath: string, relativePath: string = ''): Promise<ProjectEntry[]> {
  const { root, resolved } = resolveProjectEntry(projectPath, relativePath);
  const directoryStat = await fsp.lstat(resolved);
  if (!directoryStat.isDirectory()) throw new Error('Path is not a directory');

  const dirents = await fsp.readdir(resolved, { withFileTypes: true });
  const entries = await mapLimit(dirents, LIST_AT_ONCE, (dirent) => entryOf(root, resolved, dirent));
  return entries
    .filter((entry) => entry !== null)
    .sort((a, b) => {
      if (a.type === 'directory' && b.type !== 'directory') return -1;
      if (a.type !== 'directory' && b.type === 'directory') return 1;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });
}

export function readProjectFile(projectPath: string, relativePath: string, options?: PreviewOptions): PreviewFileResult {
  const { root, resolved } = resolveProjectEntry(projectPath, relativePath);
  return readPreviewFile(resolved, root, options);
}

/** Why a file is not previewed; marked PREVIEW_UNAVAILABLE when it is a file, which may still be opened. */
function unavailable(filePath: string, stat: fs.Stats): Error & { code?: string } {
  const error: Error & { code?: string } = new Error(stat.size > previewLimit(filePath) ? 'File is too large to preview' : 'File type cannot be previewed');
  if (stat.isFile()) error.code = 'PREVIEW_UNAVAILABLE';
  return error;
}

/**
 * The page that draws a presentation, in a window. Axiboard Server carries none: its terminal reads the slides' text from
 * the bytes, so the read goes on with no address.
 */
function presentationPageUrl(): string | null {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy, as it was: the app's paths are asked for only to show a presentation
  const page = (require('./app-paths') as typeof import('./app-paths')).page('pptx-preview.html');
  return fs.existsSync(page) ? createPreviewAssetUrl(page) : null;
}

/** The address a preview loads by itself: an HTML file's own, or that of the page that draws a presentation. */
function previewUrlOf(filePath: string, type: PreviewType, projectRoot: string): string | null {
  if (type === 'html') return createPreviewAssetUrl(filePath, projectRoot);
  return type === 'pptx' ? presentationPageUrl() : null;
}

function mediaType(filePath: string, type: 'image' | 'pdf' | 'pptx'): string | undefined {
  if (type === 'pdf') return 'application/pdf';
  if (type === 'pptx') return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  return IMAGE_MIME_TYPES[path.extname(filePath).toLowerCase()];
}

/** What a file holds, as its preview takes it: a picture or a document as base64, the rest as text. */
function contentOf(filePath: string, type: PreviewType, bytes: Buffer): Pick<PreviewFileResult, 'mimeType' | 'base64' | 'content'> {
  if (type === 'image' || type === 'pdf' || type === 'pptx') return { mimeType: mediaType(filePath, type), base64: bytes.toString('base64') };
  return { content: bytes.toString('utf8') };
}

/** `withVersion` adds the sha1 of the bytes read, for a caller that later checks the file is unchanged. */
export function readPreviewFile(filePath: string, projectRoot: string, { withVersion = false }: PreviewOptions = {}): PreviewFileResult {
  const stat = fs.statSync(filePath);
  if (!isViewableFile(filePath, stat)) throw unavailable(filePath, stat);
  const type = previewType(filePath);
  const result: PreviewFileResult = { filePath, previewType: type, fileUrl: pathToFileURL(filePath).href };
  const previewUrl = previewUrlOf(filePath, type, projectRoot);
  if (previewUrl) result.previewUrl = previewUrl;
  const bytes = fs.readFileSync(filePath);
  return { ...result, ...contentOf(filePath, type, bytes), ...(withVersion && { version: sha1Hex(bytes) }) };
}

/**
 * How long the system gets to say it opened a file. On Linux `shell.openPath` waits for
 * `xdg-open` to exit, and a program it starts in the foreground (or a missing handler)
 * keeps it from ever doing so: the page would wait for a reply that is never sent.
 */
export const OPEN_PATH_WAIT_MS = 10_000;

// Only called for a user opening a file, never for background preview reads.
// `unconfirmed` marks a file the system was still opening when the wait ended: taken as opened.
export async function openFileExternally(filePath: string, projectRoot: string | null | undefined, shell: OpenPathShell, waitMs = OPEN_PATH_WAIT_MS): Promise<{ filePath: string; unconfirmed?: true }> {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) throw new Error('File path must be absolute');
  let resolved = fs.realpathSync(filePath);
  if (projectRoot != null) {
    const { root } = resolveProjectEntry(projectRoot);
    resolved = resolveProjectEntry(root, path.relative(root, resolved)).resolved;
  }
  if (!fs.statSync(resolved).isFile()) throw new Error('Not a file');
  const opening = Promise.resolve(shell.openPath(resolved));
  opening.catch(() => undefined);
  let timer: NodeJS.Timeout | undefined;
  const waited = new Promise<null>((resolve) => {
    timer = setTimeout(resolve, waitMs, null);
  });
  const error = await Promise.race([opening, waited]).finally(() => clearTimeout(timer));
  if (error) throw new Error(error);
  return error === null ? { filePath: resolved, unconfirmed: true } : { filePath: resolved };
}
