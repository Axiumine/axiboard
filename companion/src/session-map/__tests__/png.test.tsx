// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';

import { hook, show, unmountAll } from '@/agents/testing/desktop';
import { pictureSize, unescaped, usePng } from '../png';

// A picture on a phone: drawn out of sight, then handed back.

let mockHasPicture = true;
const mockToDataURL = jest.fn((done: (base64: string) => void, _size?: object) => done('QUJD'));
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: () => null,
  parse: (svg: string) => svg,
  SvgAst: ({ override }: { override: { ref: { current: unknown } } }) => {
    override.ref.current = mockHasPicture ? { toDataURL: mockToDataURL } : null;
    return null;
  },
}));

beforeEach(() => {
  mockHasPicture = true;
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((run) => {
    run(0);
    return 0;
  });
});
afterEach(unmountAll);

async function draw() {
  const made = await hook(usePng);
  let picture!: Promise<string>;
  await act(async () => {
    picture = made.current.png('<svg/>', { width: 100, height: 50 });
    picture.catch(() => {});
  });
  const screen = await show(<>{made.current.element}</>);
  const away = screen.container.queryAll((view) => typeof view.props.onLayout === 'function')[0]!;
  await act(async () => (away.props.onLayout as () => void)());
  return picture;
}

describe('a picture on a phone', () => {
  it('is taken of the drawing', async () => {
    await expect(draw()).resolves.toBe('QUJD');
    expect(mockToDataURL).toHaveBeenCalledWith(expect.any(Function), { width: 200, height: 100 });
  });

  it('says when the drawing is not there', async () => {
    mockHasPicture = false;
    await expect(draw()).rejects.toThrow('could not be drawn');
  });

  it('keeps to what a phone can hold', () => {
    expect(pictureSize({ width: 8192, height: 10 })).toEqual({ width: 4096, height: 5 });
  });

  it('puts back what the drawing escaped', () => {
    const ast = { children: ['a &amp; &lt;b&gt;', { children: [], props: { title: '&quot;x&#39;', size: 2 } }], props: {} };
    expect(unescaped(ast as never)).toEqual({ children: ['a & <b>', { children: [], props: { title: '"x\'', size: 2 } }], props: {} });
  });
});
