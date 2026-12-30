// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The PowerPoint preview page (pptx-preview.html and its script): what it
// does with the messages the app sends it (the deck's bytes, the theme), the
// controls (previous, next, the slide number, the zoom, the keys) and its
// error paths, with the pptx renderer replaced by a fake that records calls.
// Characterization: the snapshots were taken from the JavaScript version.
// Run: npx vitest run src/renderer/pptx-preview/pptx-preview.test.tsx
/// <reference types="node" />
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { instance } from '../../../testing/must';
import { fillWith, query, queryOf } from '../../../testing/test-dom';

const fake = vi.hoisted(() => {
  interface Options {
    onSlideChange?: () => void;
    onSlideError?: (index: number) => void;
    [key: string]: unknown;
  }
  const state = {
    calls: [] as unknown[][],
    slideCount: 3,
    openError: null as Error | null,
    gotoError: false,
    zoomError: false,
    viewer: null as null | { opts: Options; currentSlideIndex: number; slideCount: number },
  };
  class PptxViewer {
    opts: Options;
    currentSlideIndex = 0;
    slideCount = 0;
    constructor(container: Element, opts: Options) {
      this.opts = opts;
      state.viewer = this;
      state.calls.push(['new', container.id, Object.keys(opts).sort((a, b) => a.localeCompare(b)), opts.scrollContainer && instance(opts.scrollContainer, Element).id, opts.zipLimits, opts.lazySlides, opts.lazyMedia, opts.pdfjs]);
    }
    open(buffer: ArrayBuffer, opts: { signal: AbortSignal; listOptions: unknown }): Promise<void> {
      state.calls.push(['open', buffer.byteLength, opts.signal instanceof AbortSignal, opts.listOptions]);
      if (state.openError) return Promise.reject(state.openError);
      this.slideCount = state.slideCount;
      return Promise.resolve();
    }
    goToSlide(index: number, opts: unknown): Promise<void> {
      state.calls.push(['goToSlide', index, opts]);
      if (state.gotoError) return Promise.reject(new Error('no'));
      this.currentSlideIndex = index;
      this.opts.onSlideChange?.();
      return Promise.resolve();
    }
    setZoom(value: number): Promise<void> {
      state.calls.push(['setZoom', value]);
      return state.zoomError ? Promise.reject(new Error('no')) : Promise.resolve();
    }
    destroy() {
      state.calls.push(['destroy']);
    }
  }
  return { state, PptxViewer, RECOMMENDED_ZIP_LIMITS: { limits: 'recommended' } };
});

vi.mock('@aiden0z/pptx-renderer/browser', () => ({ PptxViewer: fake.PptxViewer, RECOMMENDED_ZIP_LIMITS: fake.RECOMMENDED_ZIP_LIMITS }));

const HTML = fs.readFileSync(path.join(import.meta.dirname, '../pptx-preview.html'), 'utf8');
const BODY = HTML.slice(HTML.indexOf('<body>') + 6, HTML.indexOf('</body>'));

const added: [EventTarget, string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = [];
const originals = { window: window.addEventListener, document: document.addEventListener };

beforeEach(async () => {
  Object.assign(fake.state, { calls: [], slideCount: 3, openError: null, gotoError: false, zoomError: false, viewer: null });
  document.head.innerHTML = '';
  fillWith(document.body, BODY);
  // Every listener the page adds is taken away after the test, so one test's page does not answer the next one's messages.
  for (const [target, original] of [
    [window, originals.window],
    [document, originals.document],
  ] as const) {
    (target as EventTarget).addEventListener = function (this: EventTarget, type: string, listener: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) {
      added.push([target, type, listener, opts]);
      Reflect.apply(original, this, [type, listener, opts]);
    };
  }
  vi.resetModules();
  await import('./pptx-preview');
});

afterEach(() => {
  for (const [target, type, listener, opts] of added.splice(0)) target.removeEventListener(type, listener, opts);
  window.addEventListener = originals.window;
  document.addEventListener = originals.document;
});

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

function post(data: unknown, source: Window | null = window.parent) {
  window.dispatchEvent(new MessageEvent('message', { data, source }));
}

const pick = (sel: string): HTMLElement => query(document, sel);
const slideBox = (): HTMLInputElement => queryOf(document, '#slide', HTMLInputElement);
const zoomBox = (): HTMLSelectElement => queryOf(document, '#zoom', HTMLSelectElement);
const button = (sel: string): HTMLButtonElement => queryOf(document, sel, HTMLButtonElement);

function snap() {
  const status = pick('#status');
  const slide = slideBox();
  return {
    navHidden: pick('nav').hidden,
    status: { text: status.textContent, className: status.className, hidden: status.hidden },
    slide: { value: slide.value, max: slide.max, disabled: slide.disabled },
    count: pick('#count').textContent,
    previousDisabled: button('#previous').disabled,
    nextDisabled: button('#next').disabled,
    zoomDisabled: zoomBox().disabled,
    styles: [...document.head.querySelectorAll('style')].map((s) => s.textContent),
    calls: fake.state.calls.splice(0),
  };
}

const deck = (bytes = 4) => new ArrayBuffer(bytes);

async function opened() {
  post({ type: 'axiboard-pptx', buffer: deck() });
  await settle();
}

test('before a deck arrives: the status says it is loading, the controls are hidden', () => {
  expect(snap()).toMatchSnapshot();
});

test("a deck opens: the viewer is made with the page's options, the controls show the first of its slides", async () => {
  await opened();
  expect(snap()).toMatchSnapshot();
});

test("only the parent's axiboard-pptx message is read, and only once", async () => {
  post({ type: 'axiboard-pptx', buffer: deck() }, null);
  post({ type: 'other', buffer: deck() });
  await settle();
  const before = snap();
  await opened();
  post({ type: 'axiboard-pptx', buffer: deck(8) });
  await settle();
  expect({ before, after: snap() }).toMatchSnapshot();
});

test('bad data, an empty deck or a failing renderer say the presentation cannot be previewed', async () => {
  const out: Record<string, unknown> = {};
  post({ type: 'axiboard-pptx', buffer: 'not bytes' });
  await settle();
  out.notBytes = snap();
  for (const [name, setup] of [
    [
      'empty',
      () => {
        fake.state.slideCount = 0;
      },
    ],
    ['tooBig', () => {}],
    [
      'throws',
      () => {
        fake.state.openError = new Error('broken');
      },
    ],
  ] as const) {
    vi.resetModules();
    fillWith(document.body, BODY);
    await import('./pptx-preview');
    setup();
    post({ type: 'axiboard-pptx', buffer: name === 'tooBig' ? deck(32 * 1024 * 1024 + 1) : deck() });
    await settle();
    out[name] = snap();
  }
  expect(out).toMatchSnapshot();
});

test('previous, next, the slide number and the keys go to a slide, clamped to the deck', async () => {
  await opened();
  snap();
  const out: Record<string, unknown> = {};
  pick('#next').click();
  await settle();
  out.next = snap();
  pick('#previous').click();
  await settle();
  out.previous = snap();
  const slide = slideBox();
  slide.value = '9';
  slide.dispatchEvent(new Event('change'));
  await settle();
  out.slideNine = snap();
  slide.value = '';
  slide.dispatchEvent(new Event('change'));
  await settle();
  out.slideEmpty = snap();
  const scroll = pick('#scroll');
  for (const key of ['Home', 'ArrowRight', 'End', 'ArrowLeft', 'x']) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    scroll.dispatchEvent(event);
    await settle();
    out[`key ${key}`] = { ...snap(), prevented: event.defaultPrevented };
  }
  const withMeta = new KeyboardEvent('keydown', { key: 'ArrowRight', metaKey: true, bubbles: true, cancelable: true });
  scroll.dispatchEvent(withMeta);
  await settle();
  out.metaKey = { ...snap(), prevented: withMeta.defaultPrevented };
  const fromChild = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
  pick('#slides').dispatchEvent(fromChild);
  await settle();
  out.fromChild = { ...snap(), prevented: fromChild.defaultPrevented };
  expect(out).toMatchSnapshot();
});

test('the zoom changes and keeps the slide; failures say so', async () => {
  await opened();
  const next = pick('#next');
  next.click();
  await settle();
  snap();
  const out: Record<string, unknown> = {};
  const zoom = zoomBox();
  zoom.value = '150';
  zoom.dispatchEvent(new Event('change'));
  await settle();
  out.zoomed = snap();
  fake.state.zoomError = true;
  zoom.value = '200';
  zoom.dispatchEvent(new Event('change'));
  await settle();
  out.zoomFailed = snap();
  fake.state.gotoError = true;
  next.click();
  await settle();
  out.slideFailed = snap();
  expect(out).toMatchSnapshot();
});

test('before a deck is open, the controls do nothing but redraw', async () => {
  const zoom = zoomBox();
  zoom.value = '150';
  zoom.dispatchEvent(new Event('change'));
  pick('#scroll').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  await settle();
  expect(snap()).toMatchSnapshot();
});

test('a slide that fails is reported, and stays reported once the deck is open', async () => {
  fake.state.openError = null;
  post({ type: 'axiboard-pptx', buffer: deck() });
  fake.state.viewer?.opts.onSlideError?.(1);
  await settle();
  expect(snap()).toMatchSnapshot();
});

test("the app's theme: its style sheet is put in the page, with the slides kept in their own colours; empty takes it away", () => {
  const out: Record<string, unknown> = {};
  post({ type: 'axiboard-theme', vars: '--bg: #111;' });
  out.dark = snap();
  post({ type: 'axiboard-theme', vars: '--bg: #eee;' });
  out.light = snap();
  post({ type: 'axiboard-theme', vars: '' });
  out.own = snap();
  post({ type: 'axiboard-theme', vars: 42 });
  post({ type: 'axiboard-theme', vars: '--x: 1;' }, null);
  out.ignored = snap();
  expect(out).toMatchSnapshot();
});

test('a link in a slide does not take the frame away; other clicks pass', () => {
  pick('#slides').innerHTML = '<a href="https://example.com/x"><span id="in-link">link</span></a><span id="plain">plain</span>';
  const inLink = new MouseEvent('click', { bubbles: true, cancelable: true });
  pick('#in-link').dispatchEvent(inLink);
  const plain = new MouseEvent('click', { bubbles: true, cancelable: true });
  pick('#plain').dispatchEvent(plain);
  expect({ link: inLink.defaultPrevented, plain: plain.defaultPrevented }).toEqual({ link: true, plain: false });
});

test('leaving the page aborts the reading and destroys the viewer, once', async () => {
  await opened();
  snap();
  window.dispatchEvent(new Event('pagehide'));
  window.dispatchEvent(new Event('pagehide'));
  expect(snap().calls).toEqual([['destroy']]);
});

test('before a deck is open, the slide number box redraws the controls for an empty deck', () => {
  const slide = slideBox();
  slide.value = '2';
  slide.dispatchEvent(new Event('change'));
  const after = snap();
  expect(after.count).toBe('of 0');
  expect(after.slide).toMatchObject({ value: '1', max: '0' });
  expect(after.calls).toEqual([]);
});

test('a deck that fails to open after the page was left shows no error', async () => {
  window.dispatchEvent(new Event('pagehide'));
  fake.state.openError = new Error('closed');
  snap();
  await opened();
  const after = snap();
  expect(after.navHidden).toBe(true);
  expect(after.status.className).not.toBe('error');
  // The page is closing: the failure is not drawn and the viewer is not touched again.
  expect(after.calls.map((call) => call[0])).toEqual(['new', 'open']);
});
