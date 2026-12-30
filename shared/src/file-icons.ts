// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// file-icons.js — which icon of the file icon theme (Material Icon Theme, the
// one VS Code users know) a file or folder gets, by its name: an exact file
// name first (package.json, Dockerfile), then its extensions from the longest
// (test.ts before ts), then the plain file icon. A folder by its name
// (src, docs, node_modules), open or closed.
//
// The desktop's theme data is src/renderer/ui/file-icon-theme.generated.ts,
// generated from the material-icon-theme package by scripts/build-file-icons.mjs;
// the icons are that package's SVG files. Shared with the phone app, which brings its own
// subset of the icons (@axiboard/shared): no DOM, no Node.
import { textOf } from './text-of';

type FileIconTheme = {
  version: string;
  file: string;
  folder: string;
  folderOpen: string;
  fileNames: Record<string, string>;
  fileExtensions: Record<string, string>;
  /** Keys are normalized with folderBaseName. */
  folderNames: Record<string, string>;
  /** Icon id to SVG file name, for the icons whose drawing is another's. */
  files?: Record<string, string>;
};

type FileIconHtmlOptions = {
  dir?: boolean;
  open?: boolean;
  className?: string;
  /** The icon theme; a global FILE_ICON_THEME when left out (see fileIconHtml). */
  theme?: FileIconTheme | null;
  /** The folder the SVG files are served from. */
  iconBase?: string;
};

/**
 * The theme lists a folder name with its usual spellings (.rust, _rust,
 * -rust, __rust__); the data keeps one, and a name is looked up the same way.
 */
function folderBaseName(name: string | null | undefined): string {
  return textOf(name || '')
    .toLowerCase()
    .replace(/^(?:__|\.|_|-)/, '')
    .replace(/__$/, '');
}

/** The icon of a file or a folder where there is no theme. */
function bareIcon(dir: boolean, open: boolean): string {
  if (!dir) return 'file';
  return open ? 'folder-open' : 'folder';
}

function folderIcon(theme: FileIconTheme, lower: string, open: boolean): string {
  const icon = theme.folderNames[folderBaseName(lower)];
  if (icon) return open ? `${icon}-open` : icon;
  return open ? theme.folderOpen : theme.folder;
}

/** A file's icon by its whole name, else by its extensions from the longest, else the plain one. */
function namedIcon(theme: FileIconTheme, lower: string): string {
  const byName = theme.fileNames[lower];
  if (byName) return byName;
  for (let dot = lower.indexOf('.'); dot >= 0; dot = lower.indexOf('.', dot + 1)) {
    const icon = theme.fileExtensions[lower.slice(dot + 1)];
    if (icon) return icon;
  }
  return theme.file;
}

/** The icon's name in `theme` for a file, or a folder with { dir: true, open }. */
function fileIconName(theme: FileIconTheme | null | undefined, name: string | null | undefined, { dir = false, open = false }: { dir?: boolean; open?: boolean } = {}): string {
  if (!theme) return bareIcon(dir, open);
  const lower = textOf(name || '').toLowerCase();
  return dir ? folderIcon(theme, lower, open) : namedIcon(theme, lower);
}

// The window's helper: an <img> of the icon, from the package's folder.
const ICON_BASE = '../node_modules/material-icon-theme/icons/';

/** The SVG file (without .svg) of an icon: most have their own, some reuse another's. */
function fileIconFile(theme: FileIconTheme | null | undefined, icon: string): string {
  return (theme && theme.files && theme.files[icon]) || icon;
}

/** The page's theme, where there is one as a global. */
declare const FILE_ICON_THEME: FileIconTheme | undefined;
const pageTheme = (): FileIconTheme | undefined => (typeof FILE_ICON_THEME === 'undefined' ? undefined : FILE_ICON_THEME);

// The theme and the icons' folder are the page's unless opts gives them. The desktop's
// renderer no longer has a global FILE_ICON_THEME: its views call the wrapper in
// src/renderer/ui/file-icons.ts, which passes the imported theme. Only the classic
// copy the tests run (testing/classic) still finds the theme on the window.
function fileIconHtml(name: string | null | undefined, opts: FileIconHtmlOptions = {}): string {
  const theme = opts.theme !== undefined ? opts.theme : pageTheme();
  const iconBase = opts.iconBase || ICON_BASE;
  const icon = fileIconFile(theme, fileIconName(theme, name, opts));
  const cls = opts.className ? ` ${opts.className}` : '';
  return `<img class="file-type-icon${cls}" src="${iconBase}${icon}.svg" alt="" aria-hidden="true" draggable="false">`;
}

export type { FileIconTheme, FileIconHtmlOptions };

export { folderBaseName, fileIconName, fileIconFile, fileIconHtml };
