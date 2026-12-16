// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The TypeScript source of markdown-links, loaded as it is (the other tests run its classic copy).
const test = require('node:test');
const assert = require('node:assert/strict');

const { parseMarkdownLink, headingSlug, headingSlugs } = require('../shared/src/markdown-links.ts');

test('an empty, blank or missing address points at nothing', () => {
  assert.deepEqual(parseMarkdownLink(''), { kind: 'none' });
  assert.deepEqual(parseMarkdownLink('   '), { kind: 'none' });
  assert.deepEqual(parseMarkdownLink(undefined), { kind: 'none' });
});

test('"#name" is a section of this file, decoded; a broken escape stays as written', () => {
  assert.deepEqual(parseMarkdownLink('#setup'), { kind: 'anchor', anchor: 'setup' });
  assert.deepEqual(parseMarkdownLink('#set%20up'), { kind: 'anchor', anchor: 'set up' });
  assert.deepEqual(parseMarkdownLink('#100%'), { kind: 'anchor', anchor: '100%' });
});

test('a scheme-relative or other-scheme address is external', () => {
  assert.deepEqual(parseMarkdownLink('//example.test/a'), { kind: 'external', url: '//example.test/a' });
  assert.deepEqual(parseMarkdownLink('https://example.test/a#b'), { kind: 'external', url: 'https://example.test/a#b' });
  assert.deepEqual(parseMarkdownLink('mailto:someone@example.test'), { kind: 'external', url: 'mailto:someone@example.test' });
});

test('"name:12" reads as a path with a line, not as a scheme', () => {
  assert.deepEqual(parseMarkdownLink('README.md:12'), { kind: 'file', path: 'README.md:12', anchor: '' });
  assert.deepEqual(parseMarkdownLink('a.js:3-9#top'), { kind: 'file', path: 'a.js:3-9', anchor: 'top' });
});

test('a file: address becomes the path it names, a Windows drive without its leading slash', () => {
  assert.deepEqual(parseMarkdownLink('file:///home/u/a.md'), { kind: 'file', path: '/home/u/a.md', anchor: '' });
  assert.deepEqual(parseMarkdownLink('file://localhost/home/u/a.md'), { kind: 'file', path: '/home/u/a.md', anchor: '' });
  assert.deepEqual(parseMarkdownLink('file:///C:/x/a.md'), { kind: 'file', path: 'C:/x/a.md', anchor: '' });
  assert.deepEqual(parseMarkdownLink('file:relative.md'), { kind: 'none' });
  assert.deepEqual(parseMarkdownLink('file://host/share'), { kind: 'none' });
});

test('a relative path is decoded and keeps the section or the lines it names', () => {
  assert.deepEqual(parseMarkdownLink('docs/a%20b.md'), { kind: 'file', path: 'docs/a b.md', anchor: '' });
  assert.deepEqual(parseMarkdownLink('a.md#setup'), { kind: 'file', path: 'a.md', anchor: 'setup' });
  assert.deepEqual(parseMarkdownLink('a.md#set%20up'), { kind: 'file', path: 'a.md', anchor: 'set up' });
  assert.deepEqual(parseMarkdownLink('a.js#L12'), { kind: 'file', path: 'a.js#L12', anchor: '' });
  assert.deepEqual(parseMarkdownLink('a.js#L12-L30'), { kind: 'file', path: 'a.js#L12-L30', anchor: '' });
  assert.deepEqual(parseMarkdownLink('a.js#L12C3'), { kind: 'file', path: 'a.js#L12C3', anchor: '' });
  assert.deepEqual(parseMarkdownLink('a.js#Lx'), { kind: 'file', path: 'a.js', anchor: 'Lx' });
  assert.deepEqual(parseMarkdownLink('a.md#'), { kind: 'file', path: 'a.md', anchor: '' });
});

test('the lines of a file: address stay in its path, and a query is part of a relative path', () => {
  assert.deepEqual(parseMarkdownLink('file:///#L3'), { kind: 'file', path: '/#L3', anchor: '' });
  assert.deepEqual(parseMarkdownLink('?query'), { kind: 'file', path: '?query', anchor: '' });
});

test('headingSlug writes an anchor as GitHub does', () => {
  assert.equal(headingSlug('2. Set it up!'), '2-set-it-up');
  assert.equal(headingSlug('  Déjà Vu_x  '), 'déjà-vu_x');
  assert.equal(headingSlug(''), '');
  assert.equal(headingSlug(undefined), '');
});

test('headingSlugs numbers a repeated anchor and keeps the order', () => {
  assert.deepEqual(headingSlugs(['Setup', 'Use', 'Setup', 'Setup', 'Use']), ['setup', 'use', 'setup-1', 'setup-2', 'use-1']);
  assert.deepEqual(headingSlugs([]), []);
  assert.deepEqual(headingSlugs(undefined), []);
});
