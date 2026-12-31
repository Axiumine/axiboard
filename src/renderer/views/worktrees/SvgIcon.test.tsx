// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// SvgIcon.tsx: markup that is one element is drawn as that element; anything else sits in a wrapper that adds no box.
// Run: npx vitest run src/renderer/views/worktrees/SvgIcon.test.tsx
import { render } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { must } from '../../../../testing/cov24-helpers';
import { HtmlElement, isPlainElement, SvgIcon } from './SvgIcon';
import { first } from '../../../../testing/must';

const draw = (html: string): HTMLElement => render(<HtmlElement html={html} />).container;

describe('isPlainElement', () => {
  test('empty markup and one element are plain; two elements or text are not', () => {
    expect(isPlainElement('')).toBe(true);
    expect(isPlainElement('<svg width="9"><path d="M0 0"/></svg>')).toBe(true);
    expect(isPlainElement('<img src="a.png">')).toBe(true);
    expect(isPlainElement('<path d="M0 0"/>')).toBe(true);
    // The tags of its own name inside it must open and close in pairs.
    expect(isPlainElement('<b><b>a</b>')).toBe(false);
    expect(isPlainElement('<b>a</b></b>')).toBe(false);
    expect(isPlainElement('just text')).toBe(false);
    // An element that is neither closed nor void nor self-closed has no exact React form.
    expect(isPlainElement('<span>')).toBe(false);
    // Nor has one with text after it that nothing closes, or one whose opening tag does not end.
    expect(isPlainElement('<span>text')).toBe(false);
    expect(isPlainElement('<span x=1>')).toBe(false);
  });
});

describe('HtmlElement and SvgIcon', () => {
  test('nothing for an empty string', () => {
    expect(draw('').innerHTML).toBe('');
    expect(render(<SvgIcon html="" />).container.innerHTML).toBe('');
  });

  test('one svg element keeps its attributes (camelCased) and shapes', () => {
    const host = draw('<svg class="i" width="12" stroke-width="2" data-x="a &amp; b" aria-hidden="true"><path d="M0 0"/><circle cx="1" cy="2" r="3"/></svg>');
    const svg = must(host.firstElementChild);
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(svg.getAttribute('class')).toBe('i');
    expect(svg.getAttribute('stroke-width')).toBe('2');
    expect(svg.getAttribute('data-x')).toBe('a & b');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.querySelectorAll('path, circle')).toHaveLength(2);
  });

  test('an attribute with no value is a true boolean one', () => {
    const host = draw('<input disabled>');
    expect(host.querySelector('input')?.disabled).toBe(true);
    expect(host.querySelector('input')?.hasAttribute('disabled')).toBe(true);
  });

  test('a void or self-closed element has no inner markup', () => {
    expect(draw('<img src="a.png" alt="a &quot;b&quot;">').querySelector('img')?.getAttribute('alt')).toBe('a "b"');
    expect(draw('<path d="M1 1"/>').querySelector('path')?.getAttribute('d')).toBe('M1 1');
  });

  test('markup that is not one element goes in a wrapper with no box', () => {
    const host = draw('<b>a</b><i>b</i>');
    const wrap = first(host, ':scope > *');
    expect(wrap.tagName).toBe('SPAN');
    expect(wrap.style.display).toBe('contents');
    expect(wrap.innerHTML).toBe('<b>a</b><i>b</i>');
  });

  test('an element whose own tags do not pair up is drawn as markup in a wrapper', () => {
    const host = draw('<b><b>a</b>');
    expect(first(host, ':scope > *').style.display).toBe('contents');
  });

  test('SvgIcon draws the svg it is given', () => {
    const { container } = render(<SvgIcon html='<svg width="5"></svg>' />);
    expect(container.querySelector('svg')?.getAttribute('width')).toBe('5');
  });
});
