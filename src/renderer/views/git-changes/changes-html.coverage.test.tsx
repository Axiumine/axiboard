// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// htmlNodes (changes-html.tsx): an HTML string as React elements, and the Git tab's icons with their default sizes.
// Run: npx vitest run src/renderer/views/git-changes/changes-html.coverage.test.tsx
import * as React from 'react';
import { render } from '@testing-library/react';
import { expect, test } from 'vitest';
import { GICONS, htmlNodes, PICONS } from './changes-html';
import { wireGitChanges } from '../../app/wire/git-changes';

wireGitChanges();

const html = (nodes: React.ReactNode): string => render(<div>{nodes}</div>).container.innerHTML;

test('an empty string is nothing', () => {
  expect(htmlNodes('')).toBeNull();
});

test('one element is one element, with its attributes under their React names', () => {
  const out = html(htmlNodes('<label class="a" for="x" data-k="1" aria-label="l" stroke-width="2">hi</label>'));
  expect(out).toBe('<div><label class="a" for="x" data-k="1" aria-label="l" stroke-width="2">hi</label></div>');
});

test('text, several elements and a comment: text stays text, a comment is dropped', () => {
  const nodes = htmlNodes('before<b>one</b><!-- gone --><i>two</i>');
  expect(Array.isArray(nodes)).toBe(true);
  expect(html(nodes)).toBe('<div>before<b>one</b><i>two</i></div>');
});

test('a string that was read once gives the same nodes again', () => {
  expect(htmlNodes('<hr>')).toBe(htmlNodes('<hr>'));
});

test('an element with no child is an empty element', () => {
  expect(html(htmlNodes('<span></span>'))).toBe('<div><span></span></div>');
});

test('the icons are drawn at their own size unless a size is given', () => {
  for (const [icon, size] of [
    [GICONS.plus, 13],
    [GICONS.minus, 13],
    [GICONS.check, 13],
    [GICONS.edit, 13],
    [GICONS.discard, 13],
    [PICONS.chevronDown, 11],
    [PICONS.chevronRight, 11],
    [PICONS.folder, 12],
    [PICONS.branch, 12],
    [PICONS.list, 14],
    [PICONS.tree, 14],
    [PICONS.refresh, 14],
  ] as const) {
    expect(icon()).toContain(`width="${size}" height="${size}"`);
    expect(icon(20)).toContain('width="20" height="20"');
  }
});
