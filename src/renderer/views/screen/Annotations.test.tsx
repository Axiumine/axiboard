// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A drawing over the screen: each kind of mark, its words, and whose it is.
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { drawingHash } from '../../../common/screen-drawing';
import type { Area } from '../../../main/screen/coordinates';
import type { Mark } from '../../../main/screen/marks';
import { Annotations } from './Annotations';
import { installAnnotations } from './island';

const at = { x: 100, y: 60 };
const about = { x: 0, y: 0, width: 1600, height: 1000 };
const draw = (marks: Mark[], keys: string | null = 'Ctrl+Shift+Backspace', within: Area[] = [about]) => render(<Annotations drawing={{ by: '"Fix the parser"', keys, about, within, marks }} />).container;
const attributes = (element: Element | null, ...names: string[]) => names.map((name) => element?.getAttribute(name));

afterEach(cleanup);

describe('a drawing', () => {
  test('always says that Axiboard made it, for whom, and how to take it away', () => {
    expect(draw([]).querySelector('.annotations-tag')?.textContent).toBe('Drawn by Axiboard for "Fix the parser" · Ctrl+Shift+Backspace takes it away');
    cleanup();
    expect(draw([], null).querySelector('.annotations-tag')?.textContent).toBe('Drawn by Axiboard for "Fix the parser"');
  });

  test('has a shape for each kind of mark, where it was asked for', () => {
    const page = draw([
      { kind: 'circle', at, radius: { width: 30, height: 20 }, text: null },
      { kind: 'box', area: { ...at, width: 50, height: 40 }, text: null },
      { kind: 'arrow', from: at, to: { x: 300, y: 200 }, text: null },
      { kind: 'pointer', at, text: null },
      { kind: 'step', at, number: 3, text: null },
    ]);
    expect(attributes(page.querySelector('ellipse'), 'cx', 'cy', 'rx', 'ry')).toEqual(['100', '60', '30', '20']);
    expect(attributes(page.querySelector('.annotation-box'), 'x', 'y', 'width', 'height')).toEqual(['100', '60', '50', '40']);
    expect(attributes(page.querySelector('line'), 'x1', 'y1', 'x2', 'y2')).toEqual(['100', '60', '300', '200']);
    expect(attributes(page.querySelector('.annotation-dot'), 'cx', 'cy')).toEqual(['100', '60']);
    expect(page.querySelector('.annotation-step text')?.textContent).toBe('3');
    expect(page.querySelectorAll('.annotation-text')).toHaveLength(0);
  });

  test('has its words beside the mark, clear of its shape', () => {
    const text = 'Here';
    const page = draw([
      { kind: 'circle', at, radius: { width: 30, height: 20 }, text },
      { kind: 'box', area: { ...at, width: 50, height: 40 }, text },
      { kind: 'arrow', from: at, to: { x: 300, y: 200 }, text },
      { kind: 'pointer', at, text },
      { kind: 'step', at, number: 3, text },
      { kind: 'label', at, text },
    ]);
    const places = [...page.querySelectorAll<HTMLElement>('.annotation-text')].map(({ style, textContent }) => [style.left, style.top, textContent]);
    expect(places).toEqual([
      ['100px', '88px', text],
      ['100px', '108px', text],
      ['100px', '68px', text],
      ['116px', '68px', text],
      ['120px', '48px', text],
      ['100px', '60px', text],
    ]);
  });

  test('keeps its words in what it is about, and says whose it is at its foot', () => {
    const page = draw([
      { kind: 'label', at: { x: 1590, y: 995 }, text: 'Far' },
      { kind: 'label', at: { x: -5, y: -9 }, text: 'Near' },
    ]);
    expect([...page.querySelectorAll<HTMLElement>('.annotation-text')].map(({ style }) => [style.left, style.top, style.maxWidth])).toEqual([
      ['1527px', '962px', '65px'],
      ['8px', '8px', '80px'],
    ]);
    const { left, top } = page.querySelector<HTMLElement>('.annotations-tag')?.style ?? {};
    expect([left, top]).toEqual(['800px', '958px']);
  });
});

describe('where it may be seen', () => {
  test('is cut out of all that is drawn, its words and its name too', () => {
    const page = draw([{ kind: 'label', at, text: 'Here' }], null, [
      { x: 0, y: 0, width: 1600, height: 100 },
      { x: 0, y: 300, width: 20, height: 700 },
    ]);
    const layer = page.querySelector<HTMLElement>('.annotations');
    expect(layer?.style.clipPath).toBe('path("M0 0h1600v100h-1600zM0 300h20v700h-20z")');
    expect(page.children).toHaveLength(1);
    expect(layer?.contains(page.querySelector('.annotation-text'))).toBe(true);
    expect(layer?.contains(page.querySelector('.annotations-tag'))).toBe(true);
  });

  test('is nowhere when Axiboard is over all of it', () => {
    expect(draw([{ kind: 'label', at, text: 'Here' }], null, []).innerHTML).toBe('');
  });
});

test('the page draws what its address says', () => {
  document.body.innerHTML = '<div id="annotations"></div>';
  window.location.hash = drawingHash({ by: '"è · #1"', keys: null, about, within: [about], marks: [{ kind: 'label', at, text: 'Qui' }] });
  installAnnotations();
  expect(document.querySelector('.annotations-tag')?.textContent).toBe('Drawn by Axiboard for "è · #1"');
  expect(document.querySelector('.annotation-text')?.textContent).toBe('Qui');
});

test('a page without the place for a drawing draws nothing', () => {
  document.body.innerHTML = '';
  installAnnotations();
  expect(document.body.innerHTML).toBe('');
});
