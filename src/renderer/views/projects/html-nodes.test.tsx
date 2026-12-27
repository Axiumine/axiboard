// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// html-nodes.tsx: markup as React nodes (the lists draw their icons and marks this way): styles as objects, attributes as props,
// SVG attributes camel-cased, the elements the theme paints handed to it, and the one element a button is handed over as.
import { render } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { first, must } from '../../../../testing/must';

vi.mock('../../theme/react', () => ({
  Painted: ({ tag, props, children }: Readonly<{ tag: string; props: Record<string, unknown>; children?: unknown }>) => (
    <i data-painted={tag} data-class={String(props.className)} data-extra={String(props['data-extra'])}>
      {unchecked(children)}
    </i>
  ),
}));

import { HtmlElement, htmlNodes, propsOf, styleObject } from './html-nodes';
import { unchecked } from '../../../../testing/stand-in';

const draw = (html: string): HTMLElement => render(<div id="host">{htmlNodes(html)}</div>).container;
const element = (html: string): Element => must(new DOMParser().parseFromString(html, 'text/html').body.firstElementChild, 'an element');

describe('styleObject', () => {
  test('is the declarations with camel-cased names, a custom property keeping its own', () => {
    expect(styleObject('Background-Color: red; --repo-color: #123; margin-top : 4px')).toEqual({ backgroundColor: 'red', '--repo-color': '#123', marginTop: '4px' });
  });

  test('skips a part that is not a declaration, or has no name', () => {
    expect(styleObject('')).toEqual({});
    expect(styleObject('color; : red; width: 2px')).toEqual({ width: '2px' });
  });
});

describe('propsOf', () => {
  test('renames the attributes React names differently, keeps data, aria and namespaced ones, and turns booleans on', () => {
    expect(propsOf(element('<label class="l" for="x" data-id="7" aria-label="a" xlink:href="#h" hidden style="color: red">t</label>'))).toEqual({
      className: 'l',
      htmlFor: 'x',
      'data-id': '7',
      'aria-label': 'a',
      'xlink:href': '#h',
      hidden: true,
      style: { color: 'red' },
    });
  });

  test('camel-cases the hyphenated attributes of an SVG, and does not take its hidden or open for booleans', () => {
    const path = must(element('<svg><path stroke-width="3" hidden="x"></path></svg>').firstElementChild, 'a path');
    expect(propsOf(path)).toEqual({ strokeWidth: '3', hidden: 'x' });
  });
});

describe('htmlNodes', () => {
  test('is nothing for no markup', () => {
    expect(htmlNodes('')).toEqual([]);
    expect(htmlNodes(null)).toEqual([]);
    expect(htmlNodes(undefined)).toEqual([]);
  });

  test('draws text and elements, drops comments, and draws the inside of a template', () => {
    const host = draw('text <b>bold</b><!-- skipped --><template><i>inside</i></template>');
    expect(first(host, '#host').innerHTML).toBe('text <b>bold</b><template></template>'.replace('<template></template>', first(host, 'template').outerHTML));
    expect(first(host, 'template i').textContent).toBe('inside');
  });

  test('hands the elements the theme paints to it', () => {
    const host = draw('<span class="proj-mark" data-extra="1">AB</span>');
    const painted = first(host, '[data-painted]');
    expect(painted.dataset.painted).toBe('span');
    expect(painted.dataset.class).toBe('proj-mark');
    expect(painted.textContent).toBe('AB');
  });

  test('keeps drawing the same markup, and a long run of different ones', () => {
    for (let i = 0; i < 520; i++) expect(htmlNodes(`<b>${i}</b>`)).toHaveLength(1);
    expect(htmlNodes('<b>0</b>')).toHaveLength(1);
  });
});

describe('HtmlElement', () => {
  test('is nothing for markup with no element', () => {
    const { container } = render(<HtmlElement html="just text" />);
    expect(container.childNodes).toHaveLength(0);
  });

  test('is the one element of the markup, with the props given over its attributes', () => {
    const onClick = vi.fn();
    const { container } = render(<HtmlElement html='<button class="a" title="old">go <i>now</i></button>' title="new" onClick={onClick} />);
    const button = first(container, 'button');
    expect(button.className).toBe('a');
    expect(button.title).toBe('new');
    expect(button.querySelector('i')?.textContent).toBe('now');
    button.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  test('hands a painted element to the theme, with the props given over its attributes', () => {
    const { container } = render(<HtmlElement html='<span class="proj-mark" data-extra="old">AB</span>' data-extra="given" />);
    const painted = first(container, '[data-painted]');
    expect(painted.dataset.extra).toBe('given');
    expect(painted.textContent).toBe('AB');
  });
});
