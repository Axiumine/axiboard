// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitHub's text in the Pull Requests view (markdown.ts, pr-markdown.tsx): the page's DOMPurify with its hook, the safe HTML of a
// message with and without it, a click on a link in it, and the text of a quote reply.
import { render } from '@testing-library/react';
import DOMPurify from 'dompurify';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { prEscape, prLinkClick, prPurify, prQuoteText, prSafeHtml } from './markdown';
import { PR_SAFE_URI, SafeHtml, safeHtml } from './pr-markdown';
import { partly, unchecked } from '../../../../testing/stand-in';
import { fieldsOf } from '../../../common/unknown-values';

const win = fieldsOf(window);
const open = vi.fn<(url: string) => void>();

beforeEach(() => {
  delete win.DOMPurify;
  window.api = unchecked<typeof window.api>({ openExternal: open });
});

afterEach(() => {
  delete win.DOMPurify;
  vi.clearAllMocks();
});

describe('without DOMPurify', () => {
  test('there is none to hand out, and a message shows as escaped plain text', () => {
    expect(prPurify()).toBeNull();
    expect(prSafeHtml('<b>bold</b>', 'a < b & c')).toBe('<p class="pr-md-plain">a &lt; b &amp; c</p>');
    expect(prSafeHtml('<b>x</b>')).toBe('<p class="pr-md-plain"></p>');
    expect(safeHtml('<b>x</b>', 'text', null)).toBe('<p class="pr-md-plain">text</p>');
  });

  test('a page whose DOMPurify cannot sanitize counts as none', () => {
    win.DOMPurify = { sanitize: 'nope' };
    expect(prPurify()).toBeNull();
    expect(prSafeHtml('<b>x</b>', 'plain')).toBe('<p class="pr-md-plain">plain</p>');
  });
});

describe('with DOMPurify', () => {
  beforeEach(() => {
    win.DOMPurify = DOMPurify(window);
  });

  test("the page's own is handed out, with its hook added once", () => {
    const first = prPurify();
    expect(first).toBe(win.DOMPurify);
    expect(prPurify()).toBe(first);
    const html = prSafeHtml('<a href="https://example.com" target="_blank">a</a>');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain('target');
  });

  test('scripts, frames, forms, styles and unsafe links are dropped; links, task boxes and images are marked', () => {
    const html = prSafeHtml(
      ['<script>alert(1)</script><iframe src="https://example.com"></iframe><form><button>go</button></form>', '<p style="color:red"><a href="javascript:alert(1)">bad</a> <a href="mailto:a@example.com">mail</a></p>', '<ul><li><input type="checkbox" checked> task</li></ul><img src="https://example.com/x.png">'].join(
        '',
      ),
    );
    expect(html).not.toMatch(/script|iframe|form|button|style=|javascript:/);
    expect(html).toContain('mailto:a@example.com');
    expect(html).toMatch(/<input[^>]*disabled/);
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('referrerpolicy="no-referrer"');
  });

  test('an empty or missing HTML gives an empty string', () => {
    expect(prSafeHtml(null)).toBe('');
    expect(safeHtml(undefined, 'x', DOMPurify(window))).toBe('');
  });

  test('a DOMPurify with no hooks is used as it is', () => {
    const sanitize = vi.fn((html: string) => `safe:${html}`);
    win.DOMPurify = { sanitize };
    expect(prSafeHtml('<b>x</b>')).toBe('safe:<b>x</b>');
    expect(prPurify()).toBe(win.DOMPurify);
  });

  test('the component draws the safe HTML in a div of its class, and the fallback text without a sanitizer', () => {
    const { container } = render(<SafeHtml html="<b>bold</b><script>x()</script>" className="body" purify={DOMPurify(window)} />);
    expect(container.querySelector('.body')?.innerHTML).toBe('<b>bold</b>');
    const plain = render(<SafeHtml html="<b>bold</b>" fallbackText="just text" purify={null} />).container;
    expect(plain.textContent).toBe('just text');
  });
});

describe('the safe URI pattern', () => {
  test('http, https and mailto pass, and so does a value with no scheme', () => {
    for (const ok of ['https://example.com', 'http://example.com', 'mailto:a@example.com', '#anchor', '/path', 'relative/path']) expect(PR_SAFE_URI.test(ok)).toBe(true);
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'vbscript:x']) expect(PR_SAFE_URI.test(bad)).toBe(false);
  });
});

describe('escaping and quoting', () => {
  test('prEscape escapes markup and treats nothing as empty', () => {
    expect(prEscape('<a & b>')).toBe('&lt;a &amp; b&gt;');
    expect(prEscape(null)).toBe('');
    expect(prEscape(undefined)).toBe('');
    expect(prEscape(7)).toBe('7');
  });

  test('a quote reply puts "> " in front of every line and a bare ">" in front of an empty one', () => {
    expect(prQuoteText('one\n\ntwo')).toBe('> one\n>\n> two\n\n');
    expect(prQuoteText('windows\r\nline  \n\n')).toBe('> windows\n> line\n\n');
    expect(prQuoteText(null)).toBe('>\n\n');
  });
});

describe("a click in GitHub's text", () => {
  const holder = (html: string): HTMLElement => {
    const div = document.createElement('div');
    div.append(...new DOMParser().parseFromString(html, 'text/html').body.childNodes);
    document.body.append(div);
    return div;
  };
  const click = (target: Element | null, currentTarget: Element) => {
    const preventDefault = vi.fn();
    prLinkClick({ target, currentTarget, preventDefault });
    return preventDefault;
  };

  test("a link opens in the browser, never in the app's window", () => {
    const div = holder('<p><a href="https://example.com/x"><b>link</b></a></p>');
    const prevented = click(div.querySelector('b'), div);
    expect(prevented).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('https://example.com/x');
  });

  test('a link to another scheme is not opened, but the click is still kept from the window', () => {
    const div = holder('<a href="mailto:a@example.com">mail</a>');
    const prevented = click(div.querySelector('a'), div);
    expect(prevented).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
  });

  test('a link with an empty href is read from its attribute', () => {
    const div = holder('<a href="">x</a>');
    expect(click(div.querySelector('a'), div)).toHaveBeenCalledTimes(1);
  });

  test('a link the page cannot give an address for is read from its attribute, and opened only when that is a web address', () => {
    const div = holder('<a href="https://example.com/attr">web</a><a href="relative/x">relative</a><a href="">empty</a>');
    const [web, relative, empty] = unchecked<[HTMLAnchorElement, HTMLAnchorElement, HTMLAnchorElement]>([...div.querySelectorAll('a')]);
    for (const link of [web, relative, empty]) Object.defineProperty(link, 'href', { value: '' });
    expect(click(relative, div)).toHaveBeenCalledTimes(1);
    expect(click(empty, div)).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    expect(click(web, div)).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('https://example.com/attr');
  });

  test('a click on something that cannot look for a link is left alone', () => {
    const div = holder('<p>text</p>');
    expect(click(partly<Element>({}), div)).not.toHaveBeenCalled();
    expect(click(unchecked<Element>(document), div)).not.toHaveBeenCalled();
  });

  test('a click that is not in a link, or in a link outside the holder, is left alone', () => {
    const div = holder('<p>text</p>');
    expect(click(div.querySelector('p'), div)).not.toHaveBeenCalled();
    expect(click(null, div)).not.toHaveBeenCalled();
    const other = holder('<a href="https://example.com">x</a>');
    expect(click(other.querySelector('a'), div)).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  test('a page whose api cannot open links does nothing more', () => {
    window.api = partly<typeof window.api>({});
    const div = holder('<a href="https://example.com">x</a>');
    expect(click(div.querySelector('a'), div)).toHaveBeenCalledTimes(1);
  });
});
