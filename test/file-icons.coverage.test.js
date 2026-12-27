// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/file-icons.ts, loaded from its source: which icon of the theme a
// file or a folder gets, and the <img> that shows it.
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../shared/src/file-icons.ts');

const theme = {
  version: '1',
  file: 'file',
  folder: 'folder-base',
  folderOpen: 'folder-base-open',
  fileNames: { 'package.json': 'nodejs', dockerfile: 'docker' },
  fileExtensions: { ts: 'typescript', 'test.ts': 'typescript-test', md: 'markdown' },
  folderNames: { src: 'folder-src', rust: 'folder-rust' },
  files: { typescript: 'ts' },
};

test('a folder name is compared without its usual decoration', () => {
  assert.equal(F.folderBaseName('.Rust'), 'rust');
  assert.equal(F.folderBaseName('__rust__'), 'rust');
  assert.equal(F.folderBaseName('_rust'), 'rust');
  assert.equal(F.folderBaseName('-rust'), 'rust');
  assert.equal(F.folderBaseName(null), '');
  assert.equal(F.folderBaseName(undefined), '');
});

test('without a theme there are the plain file and folder icons', () => {
  assert.equal(F.fileIconName(null, 'a.ts'), 'file');
  assert.equal(F.fileIconName(undefined, 'a', { dir: true }), 'folder');
  assert.equal(F.fileIconName(null, 'a', { dir: true, open: true }), 'folder-open');
});

test("a folder gets the icon of its name, open or closed, or the theme's own", () => {
  assert.equal(F.fileIconName(theme, 'src', { dir: true }), 'folder-src');
  assert.equal(F.fileIconName(theme, 'SRC', { dir: true, open: true }), 'folder-src-open');
  assert.equal(F.fileIconName(theme, '.rust', { dir: true }), 'folder-rust');
  assert.equal(F.fileIconName(theme, 'other', { dir: true }), 'folder-base');
  assert.equal(F.fileIconName(theme, 'other', { dir: true, open: true }), 'folder-base-open');
});

test('a file gets its exact name first, then its extensions from the longest, then the plain icon', () => {
  assert.equal(F.fileIconName(theme, 'package.json'), 'nodejs');
  assert.equal(F.fileIconName(theme, 'Dockerfile'), 'docker');
  assert.equal(F.fileIconName(theme, 'a.test.ts'), 'typescript-test');
  assert.equal(F.fileIconName(theme, 'a.ts'), 'typescript');
  assert.equal(F.fileIconName(theme, 'x.unknown'), 'file');
  assert.equal(F.fileIconName(theme, 'noextension'), 'file');
  assert.equal(F.fileIconName(theme, null), 'file');
});

test("an icon has its own svg unless the theme says it reuses another's", () => {
  assert.equal(F.fileIconFile(theme, 'typescript'), 'ts');
  assert.equal(F.fileIconFile(theme, 'markdown'), 'markdown');
  assert.equal(F.fileIconFile({ ...theme, files: undefined }, 'typescript'), 'typescript');
  assert.equal(F.fileIconFile(null, 'x'), 'x');
});

test('the html is an img of the icon from the base folder, with the class if one is given', () => {
  const html = F.fileIconHtml('a.ts', { theme, iconBase: '/icons/', className: 'big' });
  assert.equal(html, '<img class="file-type-icon big" src="/icons/ts.svg" alt="" aria-hidden="true" draggable="false">');
  assert.match(F.fileIconHtml('src', { theme, dir: true, open: true }), /src="\.\.\/node_modules\/material-icon-theme\/icons\/folder-src-open\.svg"/);
  assert.match(F.fileIconHtml('a.ts', { theme }), /class="file-type-icon" /);
  assert.match(F.fileIconHtml('a.ts', { theme: null }), /\/file\.svg"/);
});

test('without a theme in the options the html finds the global one', () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'FILE_ICON_THEME');
  globalThis.FILE_ICON_THEME = theme;
  try {
    assert.match(F.fileIconHtml('a.md'), /markdown\.svg/);
  } finally {
    if (had) Object.defineProperty(globalThis, 'FILE_ICON_THEME', had);
    else delete globalThis.FILE_ICON_THEME;
  }
  assert.match(F.fileIconHtml('a.md'), /\/file\.svg/);
});
