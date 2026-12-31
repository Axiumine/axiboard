// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export const PREVIEW_SCHEME = 'axiboard-preview';
export const PREVIEW_SCHEMES = [
  {
    scheme: PREVIEW_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
];
export const MAX_ASSET_BYTES = 32 * 1024 * 1024;
const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.htm': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.csv': 'text/csv',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};
// A preview receives an unguessable URL for its asset folder, never a file://
// URL or an IPC bridge. The handler only serves read-only web assets in it.
const rootsByToken = new Map<string, string>();
const tokensByRoot = new Map<string, string>();

function within(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

export function createPreviewAssetUrl(filePath: string, projectRoot: string = path.dirname(filePath)): string {
  const root = fs.realpathSync(projectRoot);
  const file = fs.realpathSync(filePath);
  if (!within(root, file)) throw new Error('Preview file is outside its asset folder');
  let token = tokensByRoot.get(root);
  if (!token) {
    token = randomBytes(24).toString('hex');
    tokensByRoot.set(root, token);
    rootsByToken.set(token, root);
  }
  const relative = path.relative(root, file).split(path.sep).map(encodeURIComponent).join('/');
  return `${PREVIEW_SCHEME}://${token}/${relative}`;
}

/** Whether a part of a path is hidden: a dotfile, repository metadata, configuration. */
const hidden = (parts: string[]): boolean => parts.some((part) => part.startsWith('.'));

/** Why a preview's request is turned down. */
interface Refused {
  status: number;
}

/** The folder and the path in it that a preview's URL names, else the status that refuses it. */
function targetOf(address: string): { root: string; candidate: string } | Refused {
  const url = new URL(address);
  const root = rootsByToken.get(url.hostname);
  if (url.protocol !== `${PREVIEW_SCHEME}:` || !root || url.username || url.password || url.port) return { status: 404 };
  const relative = decodeURIComponent(url.pathname.slice(1));
  // Do not expose dotfiles, repository metadata or hidden configuration.
  if (hidden(relative.split(/[\\/]/))) return { status: 403 };
  const candidate = path.resolve(root, relative);
  return within(root, candidate) ? { root, candidate } : { status: 403 };
}

/** The file a preview's URL names and its type, else the status that refuses it. */
async function assetOf(address: string): Promise<{ file: string; mimeType: string } | Refused> {
  const target = targetOf(address);
  if ('status' in target) return target;
  const { root } = target;
  const resolved = await fs.promises.realpath(target.candidate);
  if (!within(root, resolved) || hidden(path.relative(root, resolved).split(path.sep))) return { status: 403 };
  const mimeType = MIME_TYPES[path.extname(resolved).toLowerCase()];
  if (!mimeType) return { status: 403 };
  const stat = await fs.promises.stat(resolved);
  if (!stat.isFile()) return { status: 404 };
  return stat.size > MAX_ASSET_BYTES ? { status: 413 } : { file: resolved, mimeType };
}

export async function handlePreviewAssetRequest(request: Request): Promise<Response> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  const fail = (status: number) => new Response(null, { status, headers });
  if (request.method !== 'GET' && request.method !== 'HEAD') return fail(405);
  try {
    const asset = await assetOf(request.url);
    if ('status' in asset) return fail(asset.status);
    headers['Content-Type'] = asset.mimeType;
    const body = request.method === 'HEAD' ? null : await fs.promises.readFile(asset.file);
    return new Response(body, { headers });
  } catch {
    return fail(404);
  }
}
