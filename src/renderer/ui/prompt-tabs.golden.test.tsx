// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// showPromptDialog and bindScrollingTabs (projects-view.js) against their
// typed twins (ui/prompt-dialog.ts, ui/scrolling-tabs.ts, which the pages now
// import) and the React <PromptDialog> and <ScrollingTabs>: the
// same options and interactions give the same DOM, focus, results, scroll
// positions and calls. The legacy outputs are the goldens in
// testing/golden/rf2/__goldens__/{prompt,tabs}-*.json, captured while
// projects-view.js still had them; without them the twins run against the
// goldens alone.
// Run: npx vitest run src/renderer/ui/prompt-tabs.golden
/// <reference types="node" />
import { afterEach, beforeEach, expect, test } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { showPromptDialog } from './prompt-dialog';
import type { PromptOptions } from './prompt-dialog';
import { PromptDialog } from './PromptDialog';
import { bindScrollingTabs } from './scrolling-tabs';
import { ScrollingTabs } from './ScrollingTabs';
import { GOLDENS, golden } from './context-menu.scenarios';
import { createRequire } from 'node:module';
import { byId, first, instance, must } from '../../../testing/must';
import { partly, unchecked } from '../../../testing/stand-in';
import { setInnerHtml } from '../../../testing/test-dom';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const LEGACY_DIR = path.join(import.meta.dirname, '../legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../../testing/classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };

function block(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  if (from < 0) throw new Error(`${start} not found`);
  return source.slice(from, source.indexOf(end, from));
}

interface Legacy {
  showPromptDialog(o: PromptOptions): Promise<string | null>;
  bindScrollingTabs(tabs: HTMLElement | null, sel: string, left?: number): void;
}

function legacyApi(marker: string): Legacy | null {
  const file = legacyOrClassic(LEGACY_DIR, 'projects-view.js');
  const source = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (!source.includes(marker) || process.env.RF2_GOLDENS_ONLY === '1') return null;
  const program = [
    fs.readFileSync(legacyOrClassic(LEGACY_DIR, 'session-config.js'), 'utf8'),
    fs.readFileSync(legacyOrClassic(LEGACY_DIR, 'utils.js'), 'utf8'),
    'var PICONS = { chevronLeft: ' + block(source, '  chevronLeft: (s = 11) =>', '\n').replace('  chevronLeft: ', '').replace(/,$/, '') + ', chevronRight: ' + block(source, '  chevronRight: (s = 11) =>', '\n').replace('  chevronRight: ', '') + ' };',
    source.includes('function showPromptDialog(') ? block(source, 'function showPromptDialog(', '\nasync function promptNewTrack') : '',
    source.includes('function bindScrollingTabs(') ? block(source, 'const scrollingTabsObservers', '/** A Compare window') : '',
    `;window.__legacyRf2 = { showPromptDialog: typeof showPromptDialog === 'function' ? showPromptDialog : null,
      bindScrollingTabs: typeof bindScrollingTabs === 'function' ? bindScrollingTabs : null };`,
  ].join('\n');
  window.eval(program);
  return unchecked(Reflect.get(window, '__legacyRf2'));
}

const html = (node: Element | null = document.body) => golden.normalizeHtml(must(node), { inner: true, ignoreAttrs: ['data-react-owned'] });

function key(target: EventTarget, k: string) {
  target.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}

// --- Prompt ---

type Opener = (o: PromptOptions) => Promise<string | null>;
interface PromptApi {
  open: Opener;
  act(fn: () => void): void;
}

const FULL: PromptOptions = { title: 'Rename <project>', label: 'Name & title', value: '  Shop <one> & co  ', placeholder: 'e.g. <api>', confirm: 'Rename', help: 'Shown in the sidebar & tabs.', type: 'number', min: 2 };

const PROMPTS: Record<string, (api: PromptApi) => Promise<unknown[]>> = {
  'prompt-render': async (api) => {
    const out: unknown[] = [];
    for (const [note, o] of [
      ['full', FULL],
      ['title only', { title: 'New track' }],
      ['empty strings', { title: '', label: '', help: '', min: '' }],
    ] as const) {
      let result: unknown = 'pending';
      api.act(() => {
        void api.open(o).then((v) => {
          result = v;
        });
      });
      const input = instance(byId('ws-prompt-input'), HTMLInputElement);
      out.push({ note, html: html(), focused: document.activeElement?.id || null, value: input.value, selection: [input.selectionStart, input.selectionEnd] });
      api.act(() => key(document, 'Escape'));
      await Promise.resolve();
      out.push({ note: `${note}: Escape`, result, html: html() });
    }
    return out;
  },
  // escapeHtml leaves quotes alone, so a value with one breaks the input's
  // value attribute: kept by the twin the pages call; React writes the value
  // as it is (its <PromptDialog> is not compared on this one).
  'prompt-quote': (api) => {
    api.act(() => {
      void api.open({ title: 'Quote', value: 'Shop "one"' });
    });
    const input = instance(byId('ws-prompt-input'), HTMLInputElement);
    const out = [{ html: html(), value: input.value }];
    api.act(() => key(document, 'Escape'));
    return Promise.resolve(out);
  },
  'prompt-answers': async (api) => {
    const out: unknown[] = [];
    const ways: [string, (input: HTMLInputElement) => void][] = [
      [
        'Enter trims',
        (i) => {
          i.value = '  Build  ';
          key(i, 'Enter');
        },
      ],
      [
        'Enter on an empty field',
        (i) => {
          i.value = '   ';
          key(document.body, 'Enter');
        },
      ],
      [
        'Cancel',
        (i) => {
          i.value = 'kept?';
          first(document, '.add-project-cancel-btn').click();
        },
      ],
      [
        'the primary button',
        (i) => {
          i.value = ' Done ';
          first(document, '.add-project-add-btn').click();
        },
      ],
      [
        'another key',
        (i) => {
          i.value = 'x';
          key(i, 'a');
        },
      ],
      [
        'a click on the backdrop',
        (i) => {
          i.value = 'x';
          first(document, '.add-project-overlay').click();
        },
      ],
    ];
    for (const [note, act] of ways) {
      let result: unknown = 'pending';
      api.act(() => {
        void api.open({ title: note, value: 'start' }).then((v) => {
          result = v;
        });
      });
      api.act(() => act(instance(byId('ws-prompt-input'), HTMLInputElement)));
      await Promise.resolve();
      await Promise.resolve();
      out.push({ note, result, open: !!document.querySelector('.add-project-overlay') });
      if (document.querySelector('.add-project-overlay')) {
        api.act(() => key(document, 'Escape'));
        await Promise.resolve();
      }
    }
    // Keys after it closed reach nothing.
    let after: unknown = 'pending';
    api.act(() => {
      void api.open({ title: 'last' }).then((v) => {
        after = v;
      });
    });
    api.act(() => key(document, 'Escape'));
    api.act(() => key(document, 'Enter'));
    await Promise.resolve();
    out.push({ note: 'closed once', after, html: html() });
    return out;
  },
};

function legacyPrompt(l: Legacy): PromptApi {
  return { open: (o) => l.showPromptDialog(o), act: (fn) => fn() };
}
const twinPrompt: PromptApi = { open: showPromptDialog, act: (fn) => fn() };
function reactPrompt(): PromptApi & { dispose(): void } {
  const host = document.createElement('div');
  const root: Root = createRoot(host);
  return {
    open: (o) =>
      new Promise((resolve) => {
        root.render(
          createElement(PromptDialog, {
            ...o,
            // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_insecure_random_generator -- a React key that remounts the dialog in this test, and no secret
            key: Math.random(),
            onResult: (v: string | null) => {
              root.render(null);
              resolve(v);
            },
          }),
        );
      }),
    act: (fn) => act(fn),
    dispose: () => act(() => root.unmount()),
  };
}

// --- Scrolling tabs ---

/** A bar of 6 tabs, 100px each, in a 250px bar: scroll state kept per element (jsdom has no layout). */
function installTabsLayout() {
  const scroll = new WeakMap<Element, number>();
  const proto = window.HTMLElement.prototype;
  Object.defineProperty(proto, 'scrollLeft', {
    configurable: true,
    get(this: HTMLElement) {
      return scroll.get(this) || 0;
    },
    set(this: HTMLElement, v: number) {
      scroll.set(this, Math.max(0, Math.min(v, this.scrollWidth - this.clientWidth)));
    },
  });
  Object.defineProperty(proto, 'scrollWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.dataset.bar ? this.children.length * 100 : 0;
    },
  });
  Object.defineProperty(proto, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.dataset.bar ? Number(this.dataset.bar) : 0;
    },
  });
  proto.getBoundingClientRect = function (this: HTMLElement) {
    const r = (left: number, width: number) =>
      ({
        left,
        right: left + width,
        top: 0,
        bottom: 20,
        width,
        height: 20,
        x: left,
        y: 0,
        toJSON() {
          return this;
        },
      }) as DOMRect;
    if (this.dataset.bar) return r(10, Number(this.dataset.bar));
    const bar = this.closest<HTMLElement>('[data-bar]');
    if (bar) {
      const tab = this.closest('[data-bar] > *');
      const item = [...bar.children].findIndex((child) => child === tab);
      return r(10 + item * 100 - bar.scrollLeft, this.classList.contains('ws-tab-group') ? 100 : 90);
    }
    return r(0, 0);
  };
  Reflect.set(proto, 'scrollBy', function (this: HTMLElement, o: unknown) {
    scrolled.push(JSON.parse(JSON.stringify(o)));
  });
}
let scrolled: unknown[] = [];
let observers: { observed: number; callback: () => void; disconnected: boolean }[] = [];
let reduceMotion = false;
function installObserver() {
  Reflect.set(
    window,
    'ResizeObserver',
    class {
      rec: { observed: number; callback: () => void; disconnected: boolean };
      constructor(callback: () => void) {
        this.rec = { observed: 0, callback, disconnected: false };
        observers.push(this.rec);
      }
      observe() {
        this.rec.observed += 1;
      }
      disconnect() {
        this.rec.disconnected = true;
      }
    },
  );
  Reflect.set(globalThis, 'ResizeObserver', Reflect.get(window, 'ResizeObserver'));
  window.matchMedia = (q: string) => partly<MediaQueryList>({ matches: reduceMotion && q.includes('reduce') });
}

const tabButton = (i: number, open: boolean): string => `<button class="${open ? 'ws-tab active' : 'ws-tab'}">Tab ${i}</button>`;
const TABS = (active: number, group = false) => Array.from({ length: 6 }, (_, i) => (group && i === active ? `<span class="ws-tab-group">${tabButton(i, true)}</span>` : tabButton(i, i === active))).join('');

interface TabsApi {
  /** Draw a bar in #host and bind it; returns the bar. */
  draw(active: number, opts?: { scrollLeft?: number; group?: boolean; width?: number }): HTMLElement;
  act(fn: () => void): void;
}

function tabState(bar: HTMLElement) {
  return { scrollLeft: bar.scrollLeft, classes: bar.className, observers: observers.map((o) => ({ observed: o.observed, disconnected: o.disconnected })) };
}

const TAB_SCENARIOS: Record<string, (api: TabsApi) => unknown[]> = {
  'tabs-bind': (api) => {
    const out: unknown[] = [];
    let bar = api.draw(5);
    out.push({ note: 'open tab at the right end', html: html(document.getElementById('host')), ...tabState(bar) });
    api.act(() => {
      bar.scrollLeft = 0;
      bar.dispatchEvent(new window.Event('scroll'));
    });
    out.push({ note: 'scrolled back to the start', ...tabState(bar) });
    api.act(() => {
      bar.scrollLeft = 120;
      bar.dispatchEvent(new window.Event('scroll'));
    });
    out.push({ note: 'in the middle', ...tabState(bar) });
    bar = api.draw(0, { scrollLeft: 300 });
    out.push({ note: 'kept scroll, open tab at the left', ...tabState(bar) });
    bar = api.draw(3, { group: true, scrollLeft: 0 });
    out.push({ note: 'open tab in a group', ...tabState(bar) });
    bar = api.draw(1, { width: 700 });
    out.push({ note: 'a bar that fits', ...tabState(bar) });
    return out;
  },
  'tabs-input': (api) => {
    const out: unknown[] = [];
    const bar = api.draw(2);
    const wheel = (deltaX: number, deltaY: number) => {
      const e = new window.WheelEvent('wheel', { deltaX, deltaY, bubbles: true, cancelable: true });
      api.act(() => {
        bar.dispatchEvent(e);
      });
      return e.defaultPrevented;
    };
    out.push({ note: 'wheel down', prevented: wheel(0, 40), ...tabState(bar) });
    out.push({ note: 'sideways swipe', prevented: wheel(30, 10), ...tabState(bar) });
    const arrows = [...document.querySelectorAll<HTMLElement>('.tabs-arrow')];
    api.act(() => arrows[1]?.click());
    reduceMotion = true;
    api.act(() => arrows[0]?.click());
    reduceMotion = false;
    out.push({ note: 'arrows', scrolled: scrolled.splice(0) });
    const fits = api.draw(1, { width: 700 });
    const e = new window.WheelEvent('wheel', { deltaX: 0, deltaY: 40, bubbles: true, cancelable: true });
    api.act(() => {
      fits.dispatchEvent(e);
    });
    out.push({ note: 'wheel on a bar that fits', prevented: e.defaultPrevented, ...tabState(fits) });
    return out;
  },
  'tabs-resize': (api) => {
    const bar = api.draw(0);
    api.act(() => {
      bar.scrollLeft = 340;
    });
    const last = observers.filter((o) => !o.disconnected).at(-1);
    api.act(() => last?.callback());
    return [{ note: 'a resize reveals the open tab and syncs the fades', ...tabState(bar) }];
  },
};

function legacyTabs(l: Legacy): TabsApi {
  return {
    draw(active, { scrollLeft = 0, group = false, width = 250 } = {}) {
      const host = byId('host');
      // As a page draws again: a new bar where the old box was.
      setInnerHtml(host, `<div class="ws-tabs" data-bar="${width}">${TABS(active, group)}</div>`);
      const bar = first(host, '.ws-tabs');
      l.bindScrollingTabs(bar, '.ws-tab.active', scrollLeft);
      return bar;
    },
    act: (fn) => fn(),
  };
}
const twinTabs: TabsApi = legacyTabs({ bindScrollingTabs, showPromptDialog });

function reactTabs(): TabsApi & { dispose(): void } {
  let root: Root | null = null;
  return {
    draw(active, { scrollLeft = 0, group = false, width = 250 } = {}) {
      const host = byId('host');
      if (root) {
        const old = root;
        act(() => old.unmount());
      }
      host.innerHTML = '';
      root = createRoot(host);
      const children = Array.from({ length: 6 }, (_, i) => (group && i === active ? createElement('span', { key: i, className: 'ws-tab-group' }, createElement('button', { className: 'ws-tab active' }, `Tab ${i}`)) : createElement('button', { key: i, className: `ws-tab${i === active ? ' active' : ''}` }, `Tab ${i}`)));
      const current = root;
      act(() =>
        current.render(
          createElement(
            ScrollingTabs,
            {
              className: 'ws-tabs',
              activeSelector: '.ws-tab.active',
              scrollLeft,
              barRef: (el: HTMLDivElement | null) => {
                if (el) el.dataset.bar = String(width);
              },
            },
            children,
          ),
        ),
      );
      return first(host, '.ws-tabs');
    },
    act: (fn) => act(fn),
    dispose() {
      if (root) {
        const old = root;
        act(() => old.unmount());
      }
      root = null;
    },
  };
}

const disposers: (() => void)[] = [];

beforeEach(() => {
  document.body.innerHTML = '<div id="host"></div>';
  scrolled = [];
  observers = [];
  reduceMotion = false;
  installTabsLayout();
  installObserver();
});
afterEach(() => {
  for (const d of disposers.splice(0)) d();
  document.body.innerHTML = '';
});

for (const name of Object.keys(PROMPTS)) {
  test(`legacy showPromptDialog: ${name} (captures the golden)`, async () => {
    const l = legacyApi('function showPromptDialog(');
    if (!l) return;
    const drawn = await must(PROMPTS[name])(legacyPrompt(l));
    expect(() => golden.expectGolden(name, drawn, { dir: GOLDENS })).not.toThrow();
  });
  // prompt-quote: the legacy markup broke the value at its quote (value="Shop " and a stray
  // attribute: the golden keeps that). FIX-9 escapes the attributes: checked just below.
  test.skipIf(name === 'prompt-quote')(`ui/prompt-dialog equals the legacy dialog: ${name}`, async () => {
    golden.matchGolden(name, await must(PROMPTS[name])(twinPrompt), { dir: GOLDENS });
  });
  test.skipIf(name === 'prompt-quote')(`<PromptDialog> equals the legacy dialog: ${name}`, async () => {
    const api = reactPrompt();
    disposers.push(api.dispose);
    golden.matchGolden(name, await must(PROMPTS[name])(api), { dir: GOLDENS });
  });
}

test('ui/prompt-dialog keeps a quoted value whole (FIX-9)', async () => {
  const [answer] = await must(PROMPTS['prompt-quote'])(twinPrompt);
  const shown = unchecked<{ html: string; value: string }>(answer);
  expect(shown.value).toBe('Shop "one"');
  expect(shown.html).toContain('value="Shop &quot;one&quot;"');
  expect(shown.html).not.toContain('one""');
});

for (const name of Object.keys(TAB_SCENARIOS)) {
  test(`legacy bindScrollingTabs: ${name} (captures the golden)`, () => {
    const l = legacyApi('function bindScrollingTabs(');
    if (!l) return;
    expect(() => golden.expectGolden(name, must(TAB_SCENARIOS[name])(legacyTabs(l)), { dir: GOLDENS })).not.toThrow();
  });
  test(`ui/scrolling-tabs equals the legacy bar: ${name}`, () => {
    expect(() => golden.matchGolden(name, must(TAB_SCENARIOS[name])(twinTabs), { dir: GOLDENS })).not.toThrow();
  });
}

test('<ScrollingTabs> draws the legacy box and keeps the open tab in sight', () => {
  const api = reactTabs();
  disposers.push(api.dispose);
  const expected = JSON.parse(fs.readFileSync(path.join(GOLDENS, 'tabs-bind.json'), 'utf8')) as { html?: string[]; scrollLeft: number; classes: string }[];
  const bar = api.draw(5);
  const shownFirst = must(expected[0]);
  expect(html(document.getElementById('host')), 'html differs').toBe(must(shownFirst.html).join('\n'));
  expect({ scrollLeft: bar.scrollLeft, classes: bar.className }, 'state differs').toEqual({ scrollLeft: shownFirst.scrollLeft, classes: shownFirst.classes });
  api.act(() => {
    bar.scrollLeft = 120;
    bar.dispatchEvent(new window.Event('scroll', { bubbles: true }));
  });
  const classes = (c: string) => c.split(' ').sort((a, b) => a.localeCompare(b));
  expect(classes(bar.className), 'scroll classes differ').toEqual(classes(must(expected[2]).classes));
  const grouped = api.draw(3, { group: true });
  expect(grouped.scrollLeft, 'group reveal differs').toBe(must(expected[4]).scrollLeft);
});
