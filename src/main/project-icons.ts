// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// project-icons.js — the pictures of projects, kept in the data folder as
// project-icons/<projectId>-<version>.png. The window makes the 256×256 PNG
// (src/common/project-icon.ts); here it is checked, written, read and removed. The
// version is the hash of the picture, kept in projects.icon: a new picture is a
// new file name and a new version, so no window and no phone shows an old one.
// Axiboard Server has no window to draw with: it keeps a small PNG, JPEG, GIF or
// WebP as it is, under the same name, and what reads it sniffs the real type. It takes only whole ones, and one it kept
// before that is damaged shows the initials.

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { runsInServer } from './data-lock';
import { isWholePicture, pictureHeader } from './project-icon-header';
// common/project-icon is a classic script for the pages and a CommonJS module for main: required.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a script with no export statement, so an import of it has no names
const { PROJECT_ICON_SIZE } = require('../common/project-icon') as { PROJECT_ICON_SIZE: number };

// A 256 × 256 PNG is at most about 260 KB; anything far past that is not one.
const MAX_ICON_BYTES = 1024 * 1024;
// The widest and the tallest picture that is kept as it is.
const KEPT_SIDE = 1024;
const KEPT = `a PNG, JPEG, GIF or WebP picture of at most ${KEPT_SIDE} × ${KEPT_SIDE} pixels and 1 MB`;
const VERSION_RE = /^[0-9a-f]{16}$/;

/** The bytes of a base64 PNG of the icon's size, or { error }. */
export function decodeIcon(base64: unknown): { bytes: Buffer } | { error: string } {
  if (typeof base64 !== 'string' || base64.length > Math.ceil(MAX_ICON_BYTES / 3) * 4) return { error: 'The icon is not a valid image' };
  const bytes = Buffer.from(base64, 'base64');
  const header = pictureHeader(bytes);
  if (header?.type !== 'png' || header.width !== PROJECT_ICON_SIZE || header.height !== PROJECT_ICON_SIZE) {
    return { error: `The icon must be a ${PROJECT_ICON_SIZE} × ${PROJECT_ICON_SIZE} PNG` };
  }
  return { bytes };
}

/** What is wrong with a file a server would keep as it is; null for nothing. */
function keptProblem(bytes: Buffer): string | null {
  if (bytes.length > MAX_ICON_BYTES) return `The picture is larger than 1 MB. Axiboard Server keeps it as it is, so use ${KEPT}.`;
  const header = pictureHeader(bytes);
  if (!header?.width || !header.height) {
    // An SVG is text that begins with a tag.
    const svg = bytes.subarray(0, 256).toString('utf8').trimStart().startsWith('<');
    return svg ? `An SVG picture has to be drawn, which Axiboard Server cannot do. Use ${KEPT}.` : `Could not read this image. Use ${KEPT}.`;
  }
  const { width, height } = header;
  if (width > KEPT_SIDE || height > KEPT_SIDE) return `The picture is ${width} × ${height} pixels. Axiboard Server cannot draw it smaller, so use ${KEPT}.`;
  return isWholePicture(bytes) ? null : `The picture is damaged: a part of it is cut off or wrong. Use ${KEPT}.`;
}

/** The bytes of a base64 picture that a server keeps as it is, or { error }. */
export function decodeKeptIcon(base64: unknown): { bytes: Buffer } | { error: string } {
  if (typeof base64 !== 'string' || !base64) return { error: 'The file is empty' };
  const bytes = Buffer.from(base64, 'base64');
  const error = keptProblem(bytes);
  return error === null ? { bytes } : { error };
}

/** The picture as a data: URL, of the type its bytes say. */
export const iconDataUrl = (bytes: Buffer): string => `data:image/${pictureHeader(bytes)?.type ?? 'png'};base64,${bytes.toString('base64')}`;

const iconName = (projectId: string, version: string) => `${projectId}-${version}.png`;

const asText = (value: unknown): string => String(value);

/** What was found of each file: its name says what is in it, so the answer holds. */
const looked = new Map<string, boolean>();

function wholeFile(file: string): boolean {
  const was = looked.get(file);
  if (was !== undefined) return was;
  let whole: boolean;
  try {
    whole = isWholePicture(fs.readFileSync(file));
  } catch {
    return false;
  }
  looked.set(file, whole);
  return whole;
}

/** Where a project's picture is, or null when it has none, the file is gone, or a server kept a damaged one. */
export function findIcon(dir: string, projectId: string, version: unknown): string | null {
  if (!VERSION_RE.test(asText(version || ''))) return null;
  const file = path.join(dir, iconName(projectId, String(version)));
  if (!fs.existsSync(file)) return null;
  return !runsInServer() || wholeFile(file) ? file : null;
}

/** Writes the picture and returns its version. */
export function writeIcon(dir: string, projectId: string, bytes: Buffer): string {
  const version = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, iconName(projectId, version));
  const partial = `${file}.partial`;
  fs.writeFileSync(partial, bytes);
  fs.renameSync(partial, file);
  return version;
}

/** Removes a project's pictures, but for the version to keep. */
export function removeIcons(dir: string, projectId: string, keep: string | null = null): void {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return;
  }
  const prefix = `${projectId}-`;
  for (const name of names) {
    if (!name.startsWith(prefix) || !name.endsWith('.png')) continue;
    const version = name.slice(prefix.length, -'.png'.length);
    if (!VERSION_RE.test(version) || version === keep) continue;
    fs.rmSync(path.join(dir, name), { force: true });
  }
}
