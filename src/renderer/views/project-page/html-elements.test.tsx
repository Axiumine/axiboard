// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// html-elements.tsx: markup as React elements: attributes renamed as React wants them, styles as objects, text kept, the
// painted elements handed to the theme, and props given to the elements at the top.
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { first, instance } from '../../../../testing/must';

vi.mock('../../theme/react', () => ({
  Painted: ({ tag, props, children }: { tag: string; props: Record<string, unknown>; children?: ReactNode }) => (
    <i data-painted={tag} data-class={String(props.className)}>
      {children}
    </i>
  ),
}));

import { htmlElements, styleObject } from './html-elements';

const draw = (html: string, rootProps: Record<string, unknown> = {}): HTMLElement => render(<div id="host">{htmlElements(html, rootProps)}</div>).container;

describe('styleObject', () => {
  test('is the declarations as camel-cased properties, custom properties keeping their name', () => {
    expect(styleObject('background-color: red; --repo-color: #123; margin-top:4px;')).toEqual({ backgroundColor: 'red', '--repo-color': '#123', marginTop: '4px' });
  });

  test('skips what is not a declaration', () => {
    expect(styleObject('')).toEqual({});
    expect(styleObject('color; : red; ; width: 2px')).toEqual({ width: '2px' });
    expect(styleObject(' : blue')).toEqual({});
  });
});

describe('htmlElements', () => {
  test('is nothing for an empty string', () => {
    expect(htmlElements('')).toEqual([]);
  });

  test('draws elements, their text and their children', () => {
    const host = draw('plain <b>bold <i>both</i></b><!-- skipped -->tail');
    expect(first(host, '#host').innerHTML).toBe('plain <b>bold <i>both</i></b>tail');
  });

  test('renames the attributes React names differently and keeps data and aria ones', () => {
    const host = draw('<label class="l" for="x" data-id="7" aria-label="lab" tabindex="2">t</label><input id="x" maxlength="9" readonly>');
    const label = first(host, 'label');
    expect(label.className).toBe('l');
    expect(label.getAttribute('for')).toBe('x');
    expect(label.dataset.id).toBe('7');
    expect(label.getAttribute('aria-label')).toBe('lab');
    expect(label.getAttribute('tabindex')).toBe('2');
    const input = instance(first(host, 'input'), HTMLInputElement);
    expect(input.maxLength).toBe(9);
    expect(input.readOnly).toBe(true);
  });

  test('a boolean attribute is true by being there, and a style becomes an object', () => {
    const host = draw('<button disabled hidden style="margin-top: 3px; --gap: 1px">b</button>');
    const button = instance(first(host, 'button'), HTMLButtonElement);
    expect(button.disabled).toBe(true);
    expect(button.hidden).toBe(true);
    expect(button.style.marginTop).toBe('3px');
    expect(button.style.getPropertyValue('--gap')).toBe('1px');
  });

  test('hyphenated attributes of an SVG are camel-cased', () => {
    const host = draw('<svg viewBox="0 0 2 2"><path stroke-width="3" d="M0 0"></path></svg>');
    expect(first(host, 'path').getAttribute('stroke-width')).toBe('3');
  });

  test('the elements the theme paints are handed to it, with their children', () => {
    const host = draw('<span class="proj-mark" style="background: red">AB</span>');
    const painted = first(host, '[data-painted]');
    expect(painted.dataset.painted).toBe('span');
    expect(painted.dataset.class).toBe('proj-mark');
    expect(painted.textContent).toBe('AB');
  });

  test('gives the props to each element at the top of the markup only', () => {
    const onClick = vi.fn();
    const host = draw('<button id="a"><span id="in">x</span></button><button id="b">y</button>', { onClick });
    first(host, '#a').click();
    first(host, '#b').click();
    first(host, '#in').click();
    expect(onClick).toHaveBeenCalledTimes(3);
  });
});
