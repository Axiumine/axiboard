// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The glyph maker of the Actions tab: attribute names with a dash become camel case, aria- ones stay as they are.
// Run: npx vitest run src/renderer/views/actions/tab/icons.coverage.test.tsx
import { render } from '@testing-library/react';
import { expect, test } from 'vitest';
import { icon } from './icons';

test('an attribute with a dash is written in camel case in the svg, and an aria one is kept', () => {
  const glyph = icon('<path d="M1 1" stroke-width="3" aria-label="Mark"/><circle cx="2" cy="2" r="1"/>', 10);
  const { container } = render(glyph());
  const path = container.querySelector('path');
  expect(path?.getAttribute('stroke-width')).toBe('3');
  expect(path?.getAttribute('aria-label')).toBe('Mark');
  expect(container.querySelector('circle')?.getAttribute('r')).toBe('1');
  expect(container.querySelector('svg')?.getAttribute('width')).toBe('10');
});

test('a word of a shape that has no value is no attribute', () => {
  const { container } = render(icon('<path hidden d="M1 1" focusable/>', 10)());
  const path = container.querySelector('path');
  expect(path?.getAttributeNames()).toEqual(['d']);
});

test('a glyph can have another size, spin, fill with the colour and have no rounded ends', () => {
  const glyph = icon('<path d="M1 1"/>', 10, { fill: 'currentColor', stroke: 'x', spin: true, linecap: false, linejoin: false, ariaHidden: false });
  const { container } = render(glyph(20));
  const svg = container.querySelector('svg');
  expect(svg?.getAttribute('width')).toBe('20');
  expect(svg?.getAttribute('class')).toBe('act-spin');
  expect(svg?.getAttribute('fill')).toBe('currentColor');
  expect(svg?.getAttribute('stroke')).toBe('currentColor');
  expect(svg?.getAttribute('stroke-linecap')).toBeNull();
  expect(svg?.getAttribute('aria-hidden')).toBeNull();
});
