// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's text in the view: its uploads addressed in full, the page's Markdown parser, and a paragraph without one.
import { afterEach, expect, test } from 'vitest';
import { markdownHtml, previewer, webOf, withUploads } from './markdown';
import { unchecked } from '../../../../../testing/stand-in';

const page = unchecked<{ marked?: unknown }>(window);
afterEach(() => { delete page.marked; });

test('the project\'s own uploads are addressed in full, other links are left', () => {
  expect(withUploads('![a](/uploads/abc/a.png) [b](/other) [c](https://x.test/uploads/)', 'https://gitlab.com/acme/widgets'))
    .toBe('![a](https://gitlab.com/acme/widgets/uploads/abc/a.png) [b](/other) [c](https://x.test/uploads/)');
});

test('the page\'s parser makes the HTML of the text', () => {
  page.marked = { parse: (text: string) => `<p>${text}</p>` };
  expect(markdownHtml('hello [x](/uploads/1)', 'https://h/p')).toBe('<p>hello [x](https://h/p/uploads/1)</p>');
});

test('a page with no parser, or one that answers late, gets the text as a paragraph, escaped', () => {
  expect(markdownHtml('a <b> & c', 'https://h/p')).toBe('<p class="pr-md-plain">a &lt;b&gt; &amp; c</p>');
  page.marked = { parse: () => Promise.resolve('<p>x</p>') };
  expect(markdownHtml('x', 'https://h/p')).toBe('<p class="pr-md-plain">x</p>');
});

test('the Preview of an editor gets the HTML, and the project\'s address is its host and path', () => {
  page.marked = { parse: (text: string) => `<i>${text}</i>` };
  expect(previewer('https://h/p')('hi')).toEqual({ ok: true, html: '<i>hi</i>' });
  expect(webOf({ host: 'git.example.com:8443', path: 'a/b/c' })).toBe('https://git.example.com:8443/a/b/c');
});
