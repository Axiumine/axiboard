// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The images of a Markdown file's preview: a relative path is the file's folder's.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { resolveImageHref } = require(srcPaths.file('src/renderer/views/viewer/markdown-images'));

test('a relative image of a Markdown file is read from its folder', () => {
  assert.equal(resolveImageHref('img/logo.png', '/docs/guide/README.md'), 'file:///docs/guide/img/logo.png');
  assert.equal(resolveImageHref('./logo.png', '/docs/guide/README.md'), 'file:///docs/guide/logo.png');
});

test('an image above the file\'s folder, or with spaces in its name, resolves too', () => {
  assert.equal(resolveImageHref('../assets/a b.png', '/docs/guide/README.md'), 'file:///docs/assets/a%20b.png');
});

test('web, data, absolute and anchored images stay as written', () => {
  for (const href of ['https://example.com/a.png', 'data:image/png;base64,AA', '/abs/a.png', '#top', '//cdn.example.com/a.png']) {
    assert.equal(resolveImageHref(href, '/docs/README.md'), href);
  }
});

test('without a file the image stays as written', () => {
  assert.equal(resolveImageHref('img.png', ''), 'img.png');
});

test('a Windows path gives a file URL with its drive', () => {
  assert.equal(resolveImageHref('img/logo.png', 'C:\\docs\\README.md'), 'file:///C:/docs/img/logo.png');
});
