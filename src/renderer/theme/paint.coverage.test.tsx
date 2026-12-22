// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The painters of the app theme: the identity one of the app's own look, and the theme's, which recolours whole inline styles
// and the fill and stroke of markup, with caches that start over when they are large.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as AppThemes from '../../../shared/src/app-themes';
import type { CSSProperties } from 'react';
import { need } from '../../../testing/need-value';
import { currentPainter, headScriptValue, painterFor } from './paint';
import { byName } from '../../../testing/must';

const win = byName(window);
const theme = need(AppThemes.getAppTheme('dark-modern'), 'theme');
const noStyle = (): CSSProperties | undefined => undefined;
const recolor = AppThemes.createRecolor(theme);

beforeEach(() => {
  win.AppThemes = { ...AppThemes };
});
afterEach(() => {
  delete win.AppThemes;
  delete win.AppTheme;
});

describe('headScriptValue', () => {
  test('reads what the head script put on window, now', () => {
    expect(headScriptValue('NothingHere')).toBeUndefined();
    win.NothingHere = 7;
    expect(headScriptValue('NothingHere')).toBe(7);
    delete win.NothingHere;
  });
});

describe('the identity painter', () => {
  test('is the one of the app\'s own look, and of a page without the theme runtime', () => {
    const identity = painterFor(null);
    delete win.AppThemes;
    expect(painterFor(theme)).toBe(identity);
    const style = { color: '#e94560' };
    expect(identity.style(style)).toBe(style);
    expect(identity.style(noStyle())).toBeUndefined();
    expect(identity.color('#e94560')).toBe('#e94560');
    expect(identity.markup('<svg fill="#e94560"></svg>')).toBe('<svg fill="#e94560"></svg>');
  });
});

describe('the theme\'s painter', () => {
  test('is made once for a theme, and gives its colours', () => {
    const painter = painterFor(theme);
    expect(painterFor(theme)).not.toBe(painterFor(null));
    expect(painter.color('#e94560', 'color')).toBe(recolor.color('#e94560', 'color'));
  });

  test('leaves alone a missing style, an empty one, empty values and what is no CSS property', () => {
    const painter = painterFor(theme);
    expect(painter.style(noStyle())).toBeUndefined();
    const empty = {};
    expect(painter.style(empty)).toBe(empty);
    const blank = { color: '' };
    expect(painter.style(blank)).toBe(blank);
    const unknown = { notACssProperty: 'x' } as Record<string, string>;
    expect(painter.style(unknown)).toBe(unknown);
    const unchanged = { width: '10px' };
    expect(painter.style(unchanged)).toBe(unchanged);
  });

  test('recolours the declarations of a style as a whole, custom properties too, and answers the same from the cache', () => {
    const painter = painterFor(theme);
    const style = { color: '#e94560', '--repo-color': '#1a1a2e', width: '4px' };
    const painted = painter.style(style) as Record<string, string>;
    expect(painted).not.toBe(style);
    expect(painted.width).toBe('4px');
    expect(painted.color).not.toBe('#e94560');
    expect(painted['--repo-color']).not.toBe('#1a1a2e');
    expect(painter.style(style)).toEqual(painted);
  });

  test('forgets its cache of styles past 2000 of them, and still answers right', () => {
    const painter = painterFor(theme);
    const first = painter.style({ color: '#e94560' }) as Record<string, string>;
    for (let i = 0; i <= 2001; i++) painter.style({ color: `#e94560`, width: `${i}px` });
    expect(painter.style({ color: '#e94560' })).toEqual(first);
  });

  test('recolours the fill and stroke of markup, leaves other attributes, and caches the answer', () => {
    const painter = painterFor(theme);
    const html = '<svg><circle fill="#e94560" stroke="none" data-fill="#e94560"></circle></svg>';
    const out = painter.markup(html);
    expect(out).toContain(`fill="${recolor.color('#e94560', 'fill')}"`);
    expect(out).toContain('stroke="none"');
    expect(out).toContain('data-fill="#e94560"');
    expect(painter.markup(html)).toBe(out);
    expect(painter.markup('<p>plain</p>')).toBe('<p>plain</p>');
  });

  test('reads an entity in a colour as the page would, and writes the painted one back escaped', () => {
    const painter = painterFor(theme);
    const out = painter.markup('<svg><path fill="&quot;#e94560&quot;" stroke="a&amp;b&lt;c&gt;d&#39;e&#x27;f"></path></svg>');
    expect(out).toContain('<svg><path ');
    expect(out).toContain('stroke="a&amp;b&lt;c&gt;d&#39;e&#x27;f"');
  });

  test('forgets its cache of markup past 200 of them', () => {
    const painter = painterFor(theme);
    const html = '<svg><circle fill="#e94560"></circle></svg>';
    const first = painter.markup(html);
    for (let i = 0; i <= 201; i++) painter.markup(`<svg id="${i}"><circle fill="#e94560"></circle></svg>`);
    expect(painter.markup(html)).toBe(first);
  });
});

describe('currentPainter', () => {
  test('follows the theme the window shows, and is the identity one without a runtime', () => {
    expect(currentPainter()).toBe(painterFor(null));
    win.AppTheme = { current: () => theme };
    expect(currentPainter()).toBe(painterFor(theme));
    win.AppTheme = { current: () => null };
    expect(currentPainter()).toBe(painterFor(null));
  });

  test('a runtime that cannot say which theme is shown is taken as none', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    win.AppTheme = { current: () => undefined };
    expect(currentPainter()).toBe(painterFor(null));
  });
});
