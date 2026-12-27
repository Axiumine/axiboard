// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Markdown of an issue, drawn with the page's own parser: uploads made whole, no parser no HTML.
import { afterEach, expect, test } from 'vitest';
import { bindPageVendors } from '../../../app/page-vendors';
import { previewer, renderMarkdown, wholeUploads } from './markdown';

const BASE = { host: 'git.example.com', path: 'acme/team/widgets' };

afterEach(() => {
  bindPageVendors(null);
});

test('a picture uploaded to the project is shown from the host its address is on', () => {
  expect(wholeUploads('![x](/uploads/abc/x.png) and [y](/other)', BASE)).toBe('![x](https://git.example.com/acme/team/widgets/uploads/abc/x.png) and [y](/other)');
});

test("the text is drawn by the page's parser, and an answer that is not text is nothing", async () => {
  bindPageVendors(() => ({ marked: { parse: (text: string) => `<p>${text}</p>` } }));
  expect(renderMarkdown('![x](/uploads/a.png)', BASE)).toBe('<p>![x](https://git.example.com/acme/team/widgets/uploads/a.png)</p>');
  expect(await previewer(BASE)('hi')).toEqual({ ok: true, html: '<p>hi</p>' });
  bindPageVendors(() => ({ marked: { parse: () => Promise.resolve('late') } }));
  expect(renderMarkdown('hi', BASE)).toBe('');
});

test('a page without a parser draws no HTML: the view shows the text as it is', () => {
  bindPageVendors(() => ({}));
  expect(renderMarkdown('hi', BASE)).toBe('');
});
