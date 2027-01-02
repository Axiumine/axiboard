// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session map saved as a file: a drawing, a picture, an indented list.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { must } from '../../../../testing/page-doubles/cov12-dom';
import { partly } from '../../../../testing/stand-in';
import { NO_FILTERS, seenMap } from '../../../../shared/src/session-map/filters';
import { layoutMap } from '../../../../shared/src/session-map/layout';
import { mapRoots } from '../../../../shared/src/session-map/tree';
import { MAP_FORMATS, exportMap } from './map-export';
import { FACTS } from './session-map.scenarios';

const seen = seenMap(mapRoots(FACTS), NO_FILTERS);
const shown = { seen, layout: layoutMap(seen.roots) };
const saved: { name: string; blob: Blob }[] = [];
const urls: Blob[] = [];
const released = vi.fn();
let pictureSize = { width: 900, height: 600 };
let drawn: { src: string; width: number; height: number } | null = null;

class Picture {
  src = '';
  readonly width = pictureSize.width;
  readonly height = pictureSize.height;
  decode(): Promise<void> {
    return Promise.resolve();
  }
}

/** A canvas that measures ten for a letter and keeps what is drawn on it. */
const pen = partly<CanvasRenderingContext2D>({
  font: '',
  fillStyle: '',
  measureText: (text: string) => partly<TextMetrics>({ width: text.length * 10 }),
  drawImage: (image: CanvasImageSource, ...[, , width = 0, height = 0]: number[]) => {
    drawn = { src: String(Reflect.get(image, 'src')), width, height };
  },
});

beforeEach(() => {
  saved.length = 0;
  urls.length = 0;
  drawn = null;
  pictureSize = { width: 900, height: 600 };
  released.mockClear();
  vi.useFakeTimers();
  vi.stubGlobal('Image', Picture);
  Object.assign(URL, { createObjectURL: (blob: Blob) => `blob:${urls.push(blob) - 1}`, revokeObjectURL: released });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function save(this: HTMLAnchorElement) {
    saved.push({ name: this.download, blob: must(urls[Number(this.href.replace('blob:', ''))]) });
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(pen);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['png'], { type: 'image/png' })));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(URL, 'createObjectURL');
  Reflect.deleteProperty(URL, 'revokeObjectURL');
});

const map = document.createElement('div');
/** What was saved: its name, its type and its text. */
const last = async (): Promise<[string, string, string]> => {
  const { name, blob } = must(saved.at(-1));
  return [name, blob.type, await blob.text()];
};

describe('the session map as a file', () => {
  test('a drawing has every card, in the colours of the theme, and its address is let go', async () => {
    await exportMap('svg', map, shown);
    const [name, type, text] = await last();
    expect([name, type]).toEqual(['session-map.svg', 'image/svg+xml']);
    expect(text).toMatch(/^<svg /);
    expect(text).toContain('Title of lead');
    expect(released).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(released).toHaveBeenCalledWith('blob:0');
  });

  test('a page that cannot measure a text draws it all the same', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    await exportMap('svg', map, shown);
    expect((await last())[2]).toContain('Title of lead');
  });

  test('a picture is that drawing at twice its size, or as large as a canvas can be', async () => {
    await exportMap('png', map, shown);
    expect((await last()).slice(0, 2)).toEqual(['session-map.png', 'image/png']);
    expect(drawn).toMatchObject({ width: 1800, height: 1200 });
    expect(decodeURIComponent(must(drawn).src)).toContain('data:image/svg+xml;charset=utf-8,<svg ');
    pictureSize = { width: 32_000, height: 1_000 };
    await exportMap('png', map, shown);
    expect(drawn).toMatchObject({ width: 16_000, height: 500 });
  });

  test('a picture that the computer cannot make is an error that says what to do', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(null));
    await expect(exportMap('png', map, shown)).rejects.toThrow('export it as SVG');
    expect(saved).toHaveLength(0);
  });

  test('an indented list has the same things', async () => {
    await exportMap('md', map, shown);
    const [name, type, text] = await last();
    expect([name, type]).toEqual(['session-map.md', 'text/markdown']);
    expect(text).toContain('Title of helper');
    expect(MAP_FORMATS.map(([format]) => format)).toEqual(['svg', 'png', 'md']);
  });
});
