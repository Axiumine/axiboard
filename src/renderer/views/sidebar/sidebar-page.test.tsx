// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of the detached sidebar's window: an empty document that looks like this one and follows it.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { buildSidebarPage, copyLook, copyStyle, keepScroll } from './sidebar-page';
import type { SidebarPage } from './sidebar-page';
import { unchecked } from '../../../../testing/stand-in';

let frame: HTMLIFrameElement;
let target: Document;
let source: Document;
let page: SidebarPage | null = null;

beforeEach(() => {
  frame = document.createElement('iframe');
  document.body.append(frame);
  target = unchecked<Document>(frame.contentDocument);
  source = document.implementation.createHTMLDocument('Axiboard');
});

afterEach(() => {
  page?.stop();
  page = null;
  frame.remove();
  vi.useRealTimers();
});

/** Lets the observers of the page run. */
const settle = () =>
  new Promise<void>((done) => {
    setTimeout(done, 0);
  });

describe('copyStyle', () => {
  test('a <style> is copied into the document and is ready at once', async () => {
    const style = source.createElement('style');
    style.textContent = '.x { color: red }';
    await expect(copyStyle(target, style)).resolves.toBeUndefined();
    expect(target.head.querySelector('style')?.textContent).toBe('.x { color: red }');
    expect(target.head.querySelector('style')?.ownerDocument).toBe(target);
  });

  test('a stylesheet link is copied with its address, and is ready when it loads or fails', async () => {
    for (const event of ['load', 'error']) {
      const link = source.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'https://example.test/app.css';
      let settled = false;
      const ready = copyStyle(target, link).then(() => {
        settled = true;
      });
      const copy = [...target.head.querySelectorAll('link')].at(-1);
      expect(copy?.href).toBe('https://example.test/app.css');
      await settle();
      expect(settled).toBe(false);
      copy?.dispatchEvent(new Event(event));
      await ready;
      expect(settled).toBe(true);
    }
  });
});

describe('copyLook', () => {
  test("the root attributes and the body classes of the source, in the window's body", () => {
    source.documentElement.setAttribute('data-theme', 'dark');
    source.documentElement.setAttribute('data-accent', 'blue');
    source.body.className = 'one two sidebar-detached';
    target.documentElement.setAttribute('data-old', 'gone');
    target.documentElement.setAttribute('data-accent', 'red');
    copyLook(target, source);
    expect(target.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(target.documentElement.getAttribute('data-accent')).toBe('blue');
    expect(target.documentElement.hasAttribute('data-old')).toBe(false);
    expect(target.body.className).toBe('one two sidebar-window');
  });

  test('without a source it follows this page', () => {
    document.documentElement.setAttribute('data-test-look', '1');
    document.body.classList.add('look-class');
    try {
      copyLook(target);
      expect(target.documentElement.getAttribute('data-test-look')).toBe('1');
      expect(target.body.classList.contains('look-class')).toBe(true);
    } finally {
      document.documentElement.removeAttribute('data-test-look');
      document.body.classList.remove('look-class');
    }
  });
});

describe('buildSidebarPage', () => {
  test('an empty page with a doctype, a base, a title, the styles and an app container', () => {
    const style = source.createElement('style');
    style.textContent = 'body { margin: 0 }';
    source.head.append(style);
    const link = source.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://example.test/a.css';
    source.head.append(link);
    const plain = source.createElement('meta');
    source.head.append(plain);
    source.documentElement.setAttribute('data-theme', 'light');
    page = buildSidebarPage(target, source, window);
    expect(target.doctype?.name).toBe('html');
    expect(target.querySelector('meta[charset]')?.getAttribute('charset')).toBe('UTF-8');
    expect(target.querySelector('base')?.href).toBe(source.baseURI);
    expect(target.title).toBe('Axiboard · Sidebar');
    expect(target.head.querySelectorAll('style')).toHaveLength(1);
    expect(target.head.querySelectorAll('link')).toHaveLength(1);
    expect(target.head.querySelector('meta[name]')).toBeNull();
    expect(target.getElementById('app-container')?.parentElement).toBe(target.body);
    expect(target.documentElement.getAttribute('data-theme')).toBe('light');
    expect(target.body.className).toBe('sidebar-window');
  });

  test('the page is ready when its styles loaded, or after the wait', async () => {
    vi.useFakeTimers();
    const link = source.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://example.test/a.css';
    source.head.append(link);
    page = buildSidebarPage(target, source, window);
    let ready = false;
    void page.ready.then(() => {
      ready = true;
    });
    await vi.advanceTimersByTimeAsync(2999);
    expect(ready).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(ready).toBe(true);
  });

  test('a page with nothing to load is ready at once', async () => {
    page = buildSidebarPage(target, source, window);
    await expect(page.ready).resolves.toBeDefined();
  });

  test('the look follows the source until the page is stopped', async () => {
    page = buildSidebarPage(target, source, window);
    source.documentElement.setAttribute('data-theme', 'dark');
    source.body.classList.add('mono');
    await settle();
    expect(target.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(target.body.classList.contains('mono')).toBe(true);
    page.stop();
    source.documentElement.setAttribute('data-theme', 'light');
    await settle();
    expect(target.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  test('a style or a stylesheet added to the source later is copied, other elements are not', async () => {
    page = buildSidebarPage(target, source, window);
    const style = source.createElement('style');
    style.textContent = '.late {}';
    const link = source.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://example.test/late.css';
    const icon = source.createElement('link');
    icon.rel = 'icon';
    const script = source.createElement('script');
    source.head.append(style, link, icon, script);
    await settle();
    expect(target.head.querySelectorAll('style')).toHaveLength(1);
    expect(target.head.querySelectorAll('link[rel="stylesheet"]')).toHaveLength(1);
    expect(target.head.querySelector('link[rel="icon"]')).toBeNull();
    expect(target.head.querySelector('script')).toBeNull();
  });

  test("the theme's variables follow the theme change, and are not copied as a style", async () => {
    const vars = source.createElement('style');
    vars.setAttribute('data-app-theme-vars', '');
    vars.textContent = ':root { --a: 1 }';
    source.head.append(vars);
    page = buildSidebarPage(target, source, window);
    expect(target.head.querySelector('style[data-app-theme-vars]')?.textContent).toBe(':root { --a: 1 }');
    const next = source.createElement('style');
    next.setAttribute('data-app-theme-vars', '');
    next.textContent = ':root { --a: 2 }';
    vars.remove();
    source.head.append(next);
    await settle();
    expect(target.head.querySelectorAll('style')).toHaveLength(1);
    window.dispatchEvent(new Event('app-theme-changed'));
    expect(target.head.querySelectorAll('style[data-app-theme-vars]')).toHaveLength(1);
    expect(target.head.querySelector('style[data-app-theme-vars]')?.textContent).toBe(':root { --a: 2 }');
    next.remove();
    window.dispatchEvent(new Event('app-theme-changed'));
    expect(target.head.querySelector('style[data-app-theme-vars]')).toBeNull();
  });

  test('stop ends the follow of the theme too', () => {
    page = buildSidebarPage(target, source, window);
    const vars = source.createElement('style');
    vars.setAttribute('data-app-theme-vars', '');
    source.head.append(vars);
    page.stop();
    window.dispatchEvent(new Event('app-theme-changed'));
    expect(target.head.querySelector('style[data-app-theme-vars]')).toBeNull();
  });

  test('it defaults to this page and this window', () => {
    document.title = 'Main window';
    page = buildSidebarPage(target);
    expect(target.title).toBe('Main window · Sidebar');
    document.title = '';
  });
});

describe('keepScroll', () => {
  test('the scroll of the lists inside is given back after the move', () => {
    const root = document.createElement('div');
    const scrolled = document.createElement('div');
    const still = document.createElement('div');
    root.append(scrolled, still);
    let top = 40;
    Object.defineProperty(scrolled, 'scrollTop', {
      get: () => top,
      set: (value: number) => {
        top = value;
      },
      configurable: true,
    });
    const move = vi.fn(() => {
      top = 0;
    });
    keepScroll(root, move);
    expect(move).toHaveBeenCalledOnce();
    expect(top).toBe(40);
    expect(still.scrollTop).toBe(0);
  });
});
