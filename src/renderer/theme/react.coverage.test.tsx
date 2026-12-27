// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The theme hooks on a page that has no theme runtime (nothing was put on window by the head script), rendered on the
// server too, and the elements of markup painted in the theme's terms.
import { renderToString } from 'react-dom/server';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, test, vi } from 'vitest';
import * as AppThemes from '../../../shared/src/app-themes';
import { need } from '../../../testing/need-value';
import { Painted, RawColors, ThemeProvider, useAccent, useAppTheme, useFont, useFonts, usePainter, useTheme } from './react';
import { byName } from '../../../testing/must';

const win = byName(window);
const theme = need(AppThemes.getAppTheme('dark-modern'), 'theme');

afterEach(() => {
  delete win.AppTheme;
  delete win.AppThemes;
  delete win.AccentColor;
  delete win.AppFont;
  vi.restoreAllMocks();
});

function Probe() {
  const current = useAppTheme();
  const accent = useAccent();
  const font = useFont('uiFont');
  const fonts = useFonts();
  const { paint } = useTheme();
  return <span>{`${current?.id ?? 'none'}|${accent}|${font}|${fonts.codeFont}|${paint('#e94560')}`}</span>;
}

describe('without the head script', () => {
  test("a page draws the app's own look, with no accent and no font", () => {
    expect(renderToString(<Probe />)).toContain('>none||||#e94560<');
  });

  test('the hooks read the runtime when it is there, on the server as on the page', () => {
    win.AppTheme = { current: () => theme };
    win.AppThemes = { ...AppThemes };
    win.AccentColor = { current: () => '#123456' };
    win.AppFont = { current: (setting: string) => `${setting}-font` };
    const html = renderToString(<Probe />);
    expect(html).toContain('dark-modern|#123456|uiFont-font|codeFont-font|');
  });
});

describe('subscriptions', () => {
  test('a window that cannot add listeners has no change to follow, and unmounts cleanly', () => {
    vi.spyOn(window, 'addEventListener').mockImplementation(() => {
      throw new Error('closed');
    });
    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => root.render(<Probe />));
    expect(container.textContent).toContain('none|');
    act(() => root.unmount());
  });

  test('a window that cannot remove listeners is left alone at unmount', () => {
    vi.spyOn(window, 'removeEventListener').mockImplementation(() => {
      throw new Error('closed');
    });
    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => root.render(<Probe />));
    expect(() => act(() => root.unmount())).not.toThrow();
  });
});

describe('Painted', () => {
  test('is the element of the markup, with no style and no children', () => {
    expect(renderToString(<Painted tag="hr" props={{ className: 'rule' }} />)).toBe('<hr class="rule"/>');
  });

  test("keeps a style, a fill and a stroke of the app's own look, and gives children to the element", () => {
    const html = renderToString(<Painted tag="g" props={{ style: { color: '#e94560' }, fill: '#e94560', stroke: 3 }} children={['a', 'b']} />);
    expect(html).toContain('style="color:#e94560"');
    expect(html).toContain('fill="#e94560"');
    expect(html).toMatch(/a(<!-- -->)?b/);
  });

  test("paints them in the theme's terms under a theme, and not inside RawColors", () => {
    win.AppTheme = { current: () => theme };
    win.AppThemes = { ...AppThemes };
    const recolor = AppThemes.createRecolor(theme);
    const painted = renderToString(<Painted tag="circle" props={{ fill: '#e94560' }} />);
    expect(painted).toContain(`fill="${recolor.color('#e94560', 'fill')}"`);
    const raw = renderToString(
      <RawColors>
        <Painted tag="circle" props={{ fill: '#e94560' }} />
      </RawColors>,
    );
    expect(raw).toContain('fill="#e94560"');
  });

  test("usePainter inside RawColors is the app's own look under any theme", () => {
    win.AppTheme = { current: () => theme };
    win.AppThemes = { ...AppThemes };
    function Color() {
      return <i>{usePainter().color('#e94560')}</i>;
    }
    expect(
      renderToString(
        <RawColors>
          <Color />
        </RawColors>,
      ),
    ).toContain('#e94560');
    expect(
      renderToString(
        <ThemeProvider>
          <Color />
        </ThemeProvider>,
      ),
    ).not.toContain('>#e94560<');
  });
});
