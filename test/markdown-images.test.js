// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The images and videos of a Markdown file's preview: a relative path is the file's folder's.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { resolveImageHref } = require(srcPaths.file('src/renderer/views/viewer/markdown-images'));

test('a relative image of a Markdown file is read from its folder', () => {
  assert.equal(resolveImageHref('img/logo.png', '/docs/guide/README.md'), 'file:///docs/guide/img/logo.png');
  assert.equal(resolveImageHref('./logo.png', '/docs/guide/README.md'), 'file:///docs/guide/logo.png');
});

test("an image above the file's folder, or with spaces in its name, resolves too", () => {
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

const { resolveHtmlMedia } = require(srcPaths.file('src/renderer/views/viewer/markdown-images'));

test("the src of a raw HTML <img> is read from the file's folder", () => {
  assert.equal(resolveHtmlMedia('<p align="center"><img src="docs/logo/a.png" width="80"></p>', '/repo/README.md'), '<p align="center"><img src="file:///repo/docs/logo/a.png" width="80"></p>');
  assert.equal(resolveHtmlMedia("<img alt='x' src='./a b.png'/>", '/repo/README.md'), '<img alt=\'x\' src="file:///repo/a%20b.png"/>');
  assert.equal(resolveHtmlMedia('<IMG SRC=img/a.png>', '/repo/README.md'), '<IMG src="file:///repo/img/a.png">');
});

test('a raw HTML <img> with a web, data, absolute or anchored src stays as written', () => {
  for (const src of ['https://example.com/a.png', 'data:image/png;base64,AA', '/abs/a.png', '//cdn.example.com/a.png']) {
    const html = `<img src="${src}">`;
    assert.equal(resolveHtmlMedia(html, '/repo/README.md'), html);
  }
});

test('a media tag that never ends stays as written', () => {
  assert.equal(resolveHtmlMedia('<img src="a.png"> <img src="b.png"', '/repo/README.md'), '<img src="file:///repo/a.png"> <img src="b.png"');
});

test('only the src of media tags changes: data-src, other tags and text stay', () => {
  const html = '<a href="docs/a.md"><img data-src="x/y.png" src="z.png"></a> <img src="a.png"> text';
  assert.equal(resolveHtmlMedia(html, '/repo/README.md'), '<a href="docs/a.md"><img data-src="x/y.png" src="file:///repo/z.png"></a> <img src="file:///repo/a.png"> text');
  assert.equal(resolveHtmlMedia('<img src="a.png">', ''), '<img src="a.png">');
});

const { previewMedia } = require(srcPaths.file('src/renderer/views/viewer/markdown-images'));
const { marked } = require('marked');

const UPLOAD = 'https://github.com/user-attachments/assets/00000000-0000-0000-0000-000000000000';
const preview = (md) => marked.parse(md, { gfm: true, breaks: true, walkTokens: previewMedia('/repo/README.md') });

test("the src and poster of a raw HTML video are read from the file's folder", () => {
  assert.equal(preview('<video src="demo.mp4" poster="img/p.png" controls></video>'), '<p><video src="file:///repo/demo.mp4" poster="file:///repo/img/p.png" controls></video></p>\n');
  assert.match(preview('<video controls>\n<source src="demo.webm">\n</video>'), /<source src="file:\/\/\/repo\/demo\.webm">/);
});

test('a GitHub upload alone in its paragraph is a player, with its link', () => {
  assert.equal(preview(`# Demo\n\n${UPLOAD}\n\ntext`), `<h1>Demo</h1>\n<p><video controls preload="metadata" src="${UPLOAD}"></video><br><a href="${UPLOAD}">${UPLOAD}</a></p>\n<p>text</p>\n`);
});

test("an upload's address in a sentence, in a link or in code, and other addresses, stay as they were", () => {
  for (const md of [`see ${UPLOAD}`, `[demo](${UPLOAD})`, `<${UPLOAD}>`, `\`${UPLOAD}\``, `    ${UPLOAD}`, 'https://example.com/a.mp4']) {
    assert.doesNotMatch(preview(md), /<video/, md);
  }
});
