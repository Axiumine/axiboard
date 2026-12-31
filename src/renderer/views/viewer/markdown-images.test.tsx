// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The images and videos of a Markdown file's preview (markdown-images.ts): a relative address is the file's
// folder's, a web, data, absolute or anchored one stays, a GitHub upload alone in its paragraph is a player.
import { marked } from 'marked';
import { describe, expect, test } from 'vitest';
import { previewMedia, resolveHtmlMedia, resolveImageHref } from './markdown-images';
import { unchecked } from '../../../../testing/stand-in';

const README = '/repo/README.md';
const UPLOAD = 'https://github.com/user-attachments/assets/00000000-0000-0000-0000-000000000000';

describe('resolveImageHref', () => {
  test('reads a relative image from the file folder, above it too, with spaces and marks in the names', () => {
    expect(resolveImageHref('img/logo.png', '/docs/guide/README.md')).toBe('file:///docs/guide/img/logo.png');
    expect(resolveImageHref('./logo.png', '/docs/guide/README.md')).toBe('file:///docs/guide/logo.png');
    expect(resolveImageHref('../assets/a b.png', '/docs/guide/README.md')).toBe('file:///docs/assets/a%20b.png');
    expect(resolveImageHref('a.png', '/my docs#1/what?/README.md')).toBe('file:///my%20docs%231/what%3F/a.png');
  });

  test('gives a Windows path its drive, and a relative file path a root', () => {
    expect(resolveImageHref('img/logo.png', 'C:\\docs\\README.md')).toBe('file:///C:/docs/img/logo.png');
    expect(resolveImageHref('logo.png', 'docs/README.md')).toBe('file:///docs/logo.png');
    expect(resolveImageHref('logo.png', 'README.md')).toBe('file:///logo.png');
  });

  test('leaves web, data, absolute and anchored addresses, and an empty one, as written', () => {
    for (const href of ['https://example.com/a.png', 'data:image/png;base64,AA', '/abs/a.png', '#top', '//cdn.example.com/a.png', 'mailto:a@b.c', '']) {
      expect(resolveImageHref(href, README)).toBe(href);
    }
  });

  test('leaves the address as written without a file, and when the folder cannot be named', () => {
    expect(resolveImageHref('img.png', '')).toBe('img.png');
    expect(resolveImageHref('img.png', '\uD800/README.md')).toBe('img.png');
  });
});

describe('resolveHtmlMedia', () => {
  test('reads the src of a raw img from the file folder, in any quoting and case', () => {
    expect(resolveHtmlMedia('<p align="center"><img src="docs/logo/a.png" width="80"></p>', README)).toBe('<p align="center"><img src="file:///repo/docs/logo/a.png" width="80"></p>');
    expect(resolveHtmlMedia("<img alt='x' src='./a b.png'/>", README)).toBe('<img alt=\'x\' src="file:///repo/a%20b.png"/>');
    expect(resolveHtmlMedia('<IMG SRC=img/a.png>', README)).toBe('<IMG src="file:///repo/img/a.png">');
  });

  test('keeps the ampersands and quotes of an address legal', () => {
    expect(resolveHtmlMedia('<img src="a.png?x=1&amp;y=2">', README)).toBe('<img src="file:///repo/a.png?x=1&amp;y=2">');
    expect(resolveHtmlMedia("<img src='a\"b.png'>", README)).toBe('<img src="file:///repo/a%22b.png">');
  });

  test('leaves a web, data, absolute or empty src, the other tags and the other attributes alone', () => {
    for (const src of ['https://example.com/a.png', 'data:image/png;base64,AA', '/abs/a.png', '//cdn.example.com/a.png', '']) {
      const html = `<img src="${src}">`;
      expect(resolveHtmlMedia(html, README)).toBe(html);
    }
    const html = '<a href="docs/a.md"><img data-src="x/y.png" src="z.png"></a> <img src="a.png"> text';
    expect(resolveHtmlMedia(html, README)).toBe('<a href="docs/a.md"><img data-src="x/y.png" src="file:///repo/z.png"></a> <img src="file:///repo/a.png"> text');
    expect(resolveHtmlMedia('<img alt="no source">', README)).toBe('<img alt="no source">');
  });

  test('leaves a media tag that never ends as written', () => {
    expect(resolveHtmlMedia('<img src="a.png"> <img src="b.png"', README)).toBe('<img src="file:///repo/a.png"> <img src="b.png"');
  });

  test('changes nothing without a file or without media', () => {
    expect(resolveHtmlMedia('<img src="a.png">', '')).toBe('<img src="a.png">');
    expect(resolveHtmlMedia('<p>text</p>', README)).toBe('<p>text</p>');
  });
});

const preview = (markdown: string): string => unchecked<string>(marked.parse(markdown, { gfm: true, breaks: true, walkTokens: previewMedia(README) }));

describe('previewMedia', () => {
  test('reads a Markdown image from the file folder, and leaves a web one', () => {
    expect(preview('![logo](img/logo.png)')).toBe('<p><img src="file:///repo/img/logo.png" alt="logo"></p>\n');
    expect(preview('![logo](https://example.com/logo.png)')).toBe('<p><img src="https://example.com/logo.png" alt="logo"></p>\n');
  });

  test('reads the src and poster of a raw video, and its sources', () => {
    expect(preview('<video src="demo.mp4" poster="img/p.png" controls></video>')).toBe('<p><video src="file:///repo/demo.mp4" poster="file:///repo/img/p.png" controls></video></p>\n');
    expect(preview('<video controls>\n<source src="demo.webm">\n</video>')).toMatch(/<source src="file:\/\/\/repo\/demo\.webm">/);
  });

  test('turns a GitHub upload alone in its paragraph into a player under which the link stays', () => {
    expect(preview(`# Demo\n\n${UPLOAD}\n\ntext`)).toBe(`<h1>Demo</h1>\n<p><video controls preload="metadata" src="${UPLOAD}"></video><br><a href="${UPLOAD}">${UPLOAD}</a></p>\n<p>text</p>\n`);
  });

  test.each([
    ['in a sentence', `see ${UPLOAD}`],
    ['in a link with a name', `[demo](${UPLOAD})`],
    ['in angle brackets', `<${UPLOAD}>`],
    ['in code', `\`${UPLOAD}\``],
    ['in a code block', `    ${UPLOAD}`],
    ['with another address', 'https://example.com/a.mp4'],
    ['with text after it', `${UPLOAD} and more`],
    ['not an upload', 'https://github.com/user-attachments/files/1/a.mp4'],
  ])('leaves an address %s as it was', (_name, markdown) => {
    expect(preview(markdown)).not.toContain('<video');
  });
});

describe('previewMedia on tokens marked does not make itself', () => {
  test('leaves a token without what it needs as it is', () => {
    const walk = previewMedia(README);
    const bare = { type: 'paragraph' };
    const emptyLink = { type: 'paragraph', tokens: [{ type: 'link' }] };
    const noHref = { type: 'image' };
    const noText = { type: 'html' };
    for (const token of [bare, emptyLink, noHref, noText]) walk(token);
    expect([bare, emptyLink, noHref, noText]).toEqual([{ type: 'paragraph' }, { type: 'paragraph', tokens: [{ type: 'link' }] }, { type: 'image' }, { type: 'html' }]);
  });
});
