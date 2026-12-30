// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's Lens view (lens.tsx) in the cases its test does not draw: the colours given to the Lens page,
// the webview's life (its page loaded, the window resized, the slot gone), the notices of a Lens that is off or does not
// answer, and the way into the view from the rest of the tab.
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { KnowledgeLens, knLens, knLensHost, knLensPlace, knLensReset, knLensShow, knLensTheme, knOpenLens } from './lens';
import { knLensState, knState, knTabHooks } from './state';
import { knowledgeHarness, renderKnowledgeView, settle } from './knowledge.scenarios';
import { pick, pickOf } from '../../../../testing/dom-query';
import { must } from '../../../../testing/dom-query';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const h = knowledgeHarness();

/** The webview of the Lens, with the calls the tab makes on it. */
function fakeWebview() {
  const host = knLensHost();
  const calls: string[] = [];
  const webview = Object.assign(pick(host, 'webview'), {
    insertCSS: vi.fn((css: string) => {
      calls.push(`css:${css.length > 0}`);
      return Promise.resolve();
    }),
    executeJavaScript: vi.fn((code: string) => {
      calls.push('js');
      return Promise.resolve(code);
    }),
    reload: vi.fn(),
  });
  return { host, webview, calls };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  knLensReset();
  for (const name of ['AccentColor', 'AppTheme', 'AppThemes']) Reflect.deleteProperty(window, name);
});

describe('the colours of the Lens', () => {
  test('nothing is sent until its page is loaded', () => {
    const { webview } = fakeWebview();
    knLensTheme();
    expect(webview.executeJavaScript).not.toHaveBeenCalled();
    knLens.webview = null;
    knLens.ready = true;
    knLensTheme();
  });

  test("the app's accent and, for a dark theme, its greys; a light theme, or a page without the theme scripts, leaves the Lens dark", () => {
    const { webview } = fakeWebview();
    knLens.ready = true;
    const sent = () => webview.executeJavaScript.mock.calls.map((c) => c[0]);
    knLensTheme();
    expect(sent().at(-1)).toContain('window.__axLensRecolor("#8088ff", null);');
    Reflect.set(window, 'AccentColor', { current: () => '#112233' });
    Reflect.set(window, 'AppTheme', { current: () => 'night' });
    Reflect.set(window, 'AppThemes', { isLight: () => false, regionColors: () => ({ background: '#000', foreground: '#fff', extra: 1 }) });
    knLensTheme();
    expect(sent().at(-1)).toContain('window.__axLensRecolor("#112233", {"background":"#000","foreground":"#fff"});');
    Reflect.set(window, 'AppThemes', { isLight: () => true, regionColors: () => ({ background: '#fff', foreground: '#000' }) });
    knLensTheme();
    expect(sent().at(-1)).toContain('"#112233", null);');
    Reflect.set(window, 'AppTheme', { current: () => null });
    knLensTheme();
    expect(sent().at(-1)).toContain('"#112233", null);');
    Reflect.deleteProperty(window, 'AppThemes');
    Reflect.set(window, 'AppTheme', { current: () => 'night' });
    knLensTheme();
    expect(sent().at(-1)).toContain('"#112233", null);');
    Reflect.deleteProperty(window, 'AppTheme');
    knLensTheme();
    expect(sent()).toHaveLength(6);
  });

  test('a page that is not there, or a script that fails, is no error', async () => {
    const { webview } = fakeWebview();
    knLens.ready = true;
    webview.executeJavaScript = vi.fn(() => {
      throw new Error('destroyed');
    });
    expect(() => {
      knLensTheme();
    }).not.toThrow();
    webview.executeJavaScript = vi.fn(() => Promise.reject(new Error('gone')));
    knLensTheme();
    await vi.advanceTimersByTimeAsync(0);
  });
});

describe('the webview', () => {
  test('its page loaded: the title and the colours are given, and again when the Lens has drawn its workspaces; the colours follow the theme', async () => {
    const { webview, calls } = fakeWebview();
    webview.dispatchEvent(new Event('dom-ready'));
    expect(knLens.ready).toBe(true);
    expect(calls).toEqual(['css:true', 'js']);
    await vi.advanceTimersByTimeAsync(1500);
    expect(calls).toEqual(['css:true', 'js', 'js']);
    window.dispatchEvent(new Event('accent-color-changed'));
    window.dispatchEvent(new Event('app-theme-changed'));
    expect(calls.filter((c) => c === 'js')).toHaveLength(4);
  });

  test('the title cannot be set when the page is gone, or when the call fails', async () => {
    const { webview, calls } = fakeWebview();
    webview.insertCSS = vi.fn(() => {
      throw new Error('destroyed');
    });
    webview.dispatchEvent(new Event('dom-ready'));
    expect(calls).toEqual(['js']);
    webview.insertCSS = vi.fn(() => Promise.reject(new Error('gone')));
    webview.dispatchEvent(new Event('dom-ready'));
    await vi.advanceTimersByTimeAsync(0);
  });

  test('a page whose process died says so over the Lens, with a button that loads it again; the message goes when it loads; the reason is in the details of the event', () => {
    const { host, webview } = fakeWebview();
    const crashed = (reason?: string) => {
      const e = new Event('render-process-gone');
      Object.assign(e, reason === undefined ? {} : { details: { reason, exitCode: 1 } });
      webview.dispatchEvent(e);
    };
    const message = () => host.querySelector('.kn-lens-error');
    crashed('clean-exit');
    expect(message()).toBeNull();
    crashed('crashed');
    expect(message()?.textContent).toBe('The Lens stopped working.Reload');
    webview.dispatchEvent(new Event('dom-ready'));
    expect(message()).toBeNull();
    // An event with no details is not a clean exit.
    crashed();
    expect(host.querySelectorAll('.kn-lens-error')).toHaveLength(1);
    crashed('oom');
    fireEvent.click(pick(host, '[data-kn-act="lens-reload"]'));
    expect(webview.reload).toHaveBeenCalledTimes(1);
    expect(message()).toBeNull();
    webview.reload = vi.fn(() => {
      throw new Error('not attached');
    });
    crashed('killed');
    expect(() => {
      fireEvent.click(pick(host, '[data-kn-act="lens-reload"]'));
    }).not.toThrow();
  });

  test("the Lens tag has no events for a page that hangs (they are the window's): nothing listens for them", () => {
    const types: string[] = [];
    const spy = vi.spyOn(EventTarget.prototype, 'addEventListener');
    try {
      knLensHost();
      spy.mock.calls.forEach(([type], i) => {
        const on: unknown = spy.mock.contexts[i];
        if (on instanceof Element && on.localName === 'webview') types.push(type);
      });
    } finally {
      spy.mockRestore();
    }
    expect(types).toContain('render-process-gone');
    expect(types).not.toContain('unresponsive');
    expect(types).not.toContain('responsive');
  });

  test('a window resized puts the Lens over its slot again; the host made twice is the same; a reset forgets it all', () => {
    const { host } = fakeWebview();
    expect(knLensHost()).toBe(host);
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    const rect = { left: 1, top: 2, width: 50, height: 60 };
    slot.getBoundingClientRect = () => ({ ...rect, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) });
    knLensShow(slot, 'http://127.0.0.1:1/');
    rect.width = 80;
    window.dispatchEvent(new Event('resize'));
    expect(host.style.width).toBe('80px');
    rect.width = 1;
    knLensPlace();
    expect(host.hidden).toBe(true);
    knLensShow(slot, 'http://127.0.0.1:1/');
    expect(knLens.ready).toBe(false);
    knLensReset();
    expect(knLens).toMatchObject({ host: null, webview: null, url: null, slot: null, timer: null, ready: false });
    expect(host.isConnected).toBe(false);
    window.dispatchEvent(new Event('resize'));
    knLensPlace();
    knLensReset();
  });

  test('a slot that is too small, or a host with no slot, hides the Lens', () => {
    knLensHost();
    knLensPlace();
    expect(knLens.host?.hidden).toBe(true);
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    slot.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 1, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) });
    knLensShow(slot, 'http://127.0.0.1:2/');
    expect(knLens.host?.hidden).toBe(true);
    expect(knLens.timer).toBeNull();
  });

  test('a Lens placed once looks again by itself every 300 ms, and a url that did not change is not loaded again', () => {
    const { webview } = fakeWebview();
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    const rect = vi.fn(() => ({ left: 0, top: 0, width: 100, height: 100, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) }));
    slot.getBoundingClientRect = rect;
    knLensShow(slot, 'http://127.0.0.1:3/');
    const timer = knLens.timer;
    vi.advanceTimersByTime(600);
    expect(rect.mock.calls).toHaveLength(3);
    knLens.ready = true;
    knLensShow(slot, 'http://127.0.0.1:3/');
    expect(knLens.ready).toBe(true);
    expect(knLens.timer).toBe(timer);
    expect(webview.getAttribute('src')).toBe('http://127.0.0.1:3/');
  });
});

describe('the view', () => {
  beforeEach(() => {
    vi.useRealTimers();
  });
  const info = (extra: Record<string, unknown> = {}) => ({ enabled: true, reachable: true, port: 9749, project: 'api', url: 'http://127.0.0.1:9749/', ...extra });
  const draw = async (lens: unknown) => {
    h.answers.knowledgeLens = () => lens;
    const view = renderKnowledgeView(KnowledgeLens);
    await settle();
    return view;
  };

  test('a Lens that could not be reached says why, and Try again asks again; an error with no words has none', async () => {
    const view = await draw({ error: 'daemon down' });
    expect(view.container.querySelector('.kn-notice-text')?.textContent).toBe('daemon down');
    h.answers.knowledgeLens = () => info();
    fireEvent.click(pick(view.container, '[data-kn-act="retry"]'));
    await settle();
    expect(view.container.querySelector('[data-kn-lens-slot]')).not.toBeNull();
  });

  test('a view drawn while the Lens is being asked for has no words yet', () => {
    h.answers.knowledgeLens = () => new Promise(() => undefined);
    const proj = must(h.page.selected);
    knLensState(knState(proj), '/work/api').loading = true;
    const view = renderKnowledgeView(KnowledgeLens);
    expect(view.container.querySelector('.kn-notice-text')).toBeNull();
    expect(view.container.querySelector('.kn-notice-title')?.textContent).toBe('The Lens could not be reached');
  });

  test('a Lens that is off can be turned on; an error is told and the button stays off; success asks again', async () => {
    const alerts: string[] = [];
    vi.spyOn(window, 'alert').mockImplementation((text: unknown) => {
      alerts.push(String(text));
    });
    const view = await draw(info({ enabled: false }));
    const enable = () => pickOf(view.container, '[data-kn-act="enable"]', HTMLButtonElement);
    expect(view.container.querySelector('.kn-notice-title')?.textContent).toBe('The Lens is off');
    h.answers.setKnowledgeConfig = () => ({ error: 'read-only config' });
    await act(async () => {
      enable().click();
      await Promise.resolve();
    });
    await settle();
    expect(alerts).toEqual(['read-only config']);
    expect(enable().disabled).toBe(true);
    h.answers.setKnowledgeConfig = () => ({});
    h.answers.knowledgeLens = () => info();
    enable().disabled = false;
    await act(async () => {
      enable().click();
      await Promise.resolve();
    });
    await settle();
    expect(view.container.querySelector('[data-kn-lens-slot]')).not.toBeNull();
  });

  test('a Lens that is on but does not answer names its port, and Try again asks again', async () => {
    const view = await draw(info({ reachable: false }));
    expect(view.container.querySelector('.kn-notice-title')?.textContent).toBe('The Lens is not answering on port 9749');
    const before = h.calls.filter((c) => c[0] === 'knowledgeLens').length;
    fireEvent.click(pick(view.container, '[data-kn-act="retry"]'));
    await settle();
    expect(h.calls.filter((c) => c[0] === 'knowledgeLens')).toHaveLength(before + 1);
  });

  test('a folder that is not indexed says the Lens opens on its project list; Reload reloads, and a webview that is not attached is no error; the browser opens the url', async () => {
    const open = vi.fn();
    const api = new Proxy(
      { openExternal: open },
      {
        get: (target, name) => (name === 'openExternal' ? target.openExternal : () => Promise.resolve(info({ project: '' }))),
      },
    );
    Object.assign(window, { api });
    const view = renderKnowledgeView(KnowledgeLens);
    await settle();
    expect(view.container.querySelector('.ws-help')?.textContent).toMatch(/^This folder is not indexed yet/);
    const reload = vi.fn();
    const webview = Object.assign(must(knLens.webview), { reload });
    fireEvent.click(pick(view.container, '[data-kn-act="reload"]'));
    expect(reload).toHaveBeenCalledTimes(1);
    Object.assign(webview, {
      reload: () => {
        throw new Error('not attached');
      },
    });
    fireEvent.click(pick(view.container, '[data-kn-act="reload"]'));
    knLens.webview = null;
    fireEvent.click(pick(view.container, '[data-kn-act="reload"]'));
    fireEvent.click(pick(view.container, '[data-kn-act="browser"]'));
    expect(open).toHaveBeenCalledWith('http://127.0.0.1:9749/');
  });

  test('a view that went away while it asked for the Lens is not drawn again', async () => {
    const waiting: (() => void)[] = [];
    h.answers.knowledgeLens = () =>
      new Promise((resolve) => {
        waiting.push(() => {
          resolve(info());
        });
      });
    const view = renderKnowledgeView(KnowledgeLens);
    view.unmount();
    waiting.forEach((done) => {
      done();
    });
    await settle();
    expect(view.props.redraw).not.toHaveBeenCalled();
  });
});

describe('the way into the view', () => {
  test('a workspace of the Lens is picked, or the Galaxy when it is not one; the tab is shown, or drawn again when it is the one on screen', () => {
    const proj = must(h.page.selected);
    h.page.tab = 'files';
    knOpenLens(proj, '/work/web', 'architecture');
    expect(knLensState(knState(proj), '/work/web').workspace).toBe('architecture');
    expect(knState(proj)).toMatchObject({ folder: '/work/web', view: 'lens' });
    expect(h.page.tab).toBe('knowledge');
    const render = vi.spyOn(knTabHooks, 'render').mockImplementation(() => undefined);
    const body = document.createElement('div');
    body.id = 'ws-body';
    body.className = 'ws-body kn-body';
    h.viewer.appendChild(body);
    knOpenLens(proj, '/work/web', 'nonsense');
    expect(knLensState(knState(proj), '/work/web').workspace).toBe('galaxy');
    knOpenLens(proj, '/work/api');
    expect(knLensState(knState(proj), '/work/api').workspace).toBe('galaxy');
    expect(render).toHaveBeenCalledTimes(2);
  });
});
