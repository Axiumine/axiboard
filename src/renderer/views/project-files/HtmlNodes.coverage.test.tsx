// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Html (HtmlNodes.tsx): icon markup read into React elements, over the shapes of markup it has to read (entities,
// comments, stray tags, quoted and bare attributes, void and self-closing elements, styles) and its cache.
// Run: npx vitest run src/renderer/views/project-files/HtmlNodes.coverage.test.tsx
import { must } from '../../../../testing/must';
import { render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { Html } from './HtmlNodes';

/** What the markup becomes in the page: the DOM React makes of it. */
const out = (html: string): string => render(<Html html={html} />).container.innerHTML;

describe('Html', () => {
  test('nothing is drawn for no markup', () => {
    expect(Html({ html: '' })).toBeNull();
    expect(out('')).toBe('');
  });

  test('text is decoded: numeric, hex and named entities, and an unknown one stays as written', () => {
    const b = must(render(<Html html={'<b>&#65;&#x42;&amp;&lt;&gt;&quot;&apos;&NBSP;&nope;&</b>'} />).container.querySelector('b'));
    expect(b.textContent).toBe('AB&<>"\'\u00a0&nope;&');
  });

  test('plain text with no tag is text', () => {
    expect(out('just text')).toBe('just text');
    expect(out('a<b>b</b>c')).toBe('a<b>b</b>c');
  });

  test('comments are dropped, an unterminated one takes the rest', () => {
    expect(out('<i>x</i><!-- gone --><i>y</i>')).toBe('<i>x</i><i>y</i>');
    expect(out('<i>x</i><!-- never closed <b>')).toBe('<i>x</i>');
  });

  test('a closing tag closes the open element, a stray one is ignored, one cut short ends the markup', () => {
    expect(out('<b>x</b>y</i>z')).toBe('<b>x</b>yz');
    expect(out('<b>x</b')).toBe('<b>x</b>');
  });

  test('a < that starts no tag is text', () => {
    expect(out('<b>1 < 2</b>')).toBe('<b>1 &lt; 2</b>');
  });

  test('attributes: quoted, single-quoted, bare, with no value, and a quote that never closes', () => {
    expect(out('<a href="x&amp;y" title=\'t "q"\' data-id=7 hidden>l</a>')).toBe('<a href="x&amp;y" title="t &quot;q&quot;" data-id="7" hidden="">l</a>');
    expect(out('<a title="open')).toBe('<a title="open"></a>');
    expect(out('<a title=')).toBe('<a title=""></a>');
    expect(out('<a title')).toBe('<a title=""></a>');
  });

  test('boolean attributes with no value are true, those with a value stay text', () => {
    expect(out('<input disabled checked><button disabled="disabled">b</button>')).toBe('<input disabled="" checked=""><button disabled="">b</button>');
  });

  test('stray slashes and characters in a tag are skipped; self-closing and void elements have no children', () => {
    expect(out('<a / x="1" = y="2">t</a>')).toBe('<a x="1" y="2">t</a>');
    expect(out('<path d="M0 0"/><br><img src="a.png"><circle r="1" />after')).toBe('<path d="M0 0"></path><br><img src="a.png"><circle r="1"></circle>after');
  });

  test('attribute names become the props React wants', () => {
    const html = out('<label class="c" for="f" tabindex="2" spellcheck="false"></label><input readonly><svg xmlns:xlink="u" viewBox="0 0 1 1" stroke-width="2" aria-label="a" data-x-y="z"></svg>');
    expect(html).toContain('class="c"');
    expect(html).toContain('for="f"');
    expect(html).toContain('tabindex="2"');
    expect(html).toContain('spellcheck="false"');
    expect(html).toContain('readonly=""');
    expect(html).toContain('viewBox="0 0 1 1"');
    expect(html).toContain('stroke-width="2"');
    expect(html).toContain('aria-label="a"');
    expect(html).toContain('data-x-y="z"');
    expect(html).toContain('xmlns:xlink="u"');
  });

  test('a style is read into properties, custom ones kept as they are, junk parts skipped', () => {
    const i = must(render(<Html html={'<i style="color: red; --my-var: 1px; margin-top:2px; nonsense; : empty; ">x</i>'} />).container.querySelector('i'));
    expect([i.style.color, i.style.getPropertyValue('--my-var'), i.style.marginTop]).toEqual(['red', '1px', '2px']);
    expect(i.style).toHaveLength(3);
  });

  test('the cache gives the same nodes again and is cleared when it fills', () => {
    expect(out('<i>cached</i>')).toBe(out('<i>cached</i>'));
    for (let n = 0; n < 2100; n++) renderToStaticMarkup(<Html html={`<i>${n}</i>`} />);
    expect(out('<i>cached</i>')).toBe('<i>cached</i>');
  });
});
