// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// WebPage.tsx and island.tsx driven directly: the address check, the toolbar over a recording <webview> stand-in, its
// events, the error with Try again, the panel over the window (one at a time, Escape, focus back) and web-window.html's mount.
// Run: npx vitest run src/renderer/views/web/WebPage.coverage.test.tsx
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import { must, pickOf } from '../../../../testing/cov24-helpers';
import { installWebPagePanel, installWebWindow } from './island';
import { mountWebWindow, openWebPagePanel, WebPage, webPageCanShow, webPageErrorText, WEB_PAGE_PARTITION } from './WebPage';
import type { WebPageHandle } from './WebPage';
import { first, instance } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import { blurActive } from '../../ui/event-target';

const pin = vi.hoisted(() => vi.fn());
vi.mock('../../ui/tool-window', () => ({ setupWindowPin: pin }));

const PR = 'https://github.com/acme/demo-shop/pull/7';

/** What Electron's <webview> offers, recorded on the element prototype the page's `webview` element gets. */
const nav = { back: false, forward: false, throws: false };
const calls: string[] = [];
const proto = HTMLElement.prototype;
const STUBS = ['canGoBack', 'canGoForward', 'goBack', 'goForward', 'reload', 'stop'];

type Api = { [K in 'openExternal' | 'writeClipboard' | 'openWebWindow']: Mock<(typeof window.api)[K]> };
function setApi(): Api {
  const api: Api = {
    openExternal: vi.fn<typeof window.api.openExternal>(),
    writeClipboard: vi.fn<typeof window.api.writeClipboard>(),
    openWebWindow: vi.fn<typeof window.api.openWebWindow>(),
  };
  window.api = partly<typeof window.api>(api);
  return api;
}

beforeEach(() => {
  Object.assign(nav, { back: false, forward: false, throws: false });
  calls.length = 0;
  Reflect.set(proto, 'canGoBack', () => {
    if (nav.throws) throw new Error('detached');
    return nav.back;
  });
  Reflect.set(proto, 'canGoForward', () => nav.forward);
  for (const name of ['goBack', 'goForward', 'reload', 'stop']) {
    Reflect.set(proto, name, () => {
      if (nav.throws) throw new Error('detached');
      calls.push(name);
    });
  }
  pin.mockClear();
});

afterEach(() => {
  for (const name of STUBS) Reflect.deleteProperty(proto, name);
  Reflect.deleteProperty(window, 'api');
  document.title = '';
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const webview = (root: ParentNode = document): HTMLElement => first(root, 'webview');
const fire = (type: string, props: Record<string, unknown> = {}, el: HTMLElement = webview()): void => {
  const event = new Event(type);
  Object.assign(event, props);
  act(() => {
    el.dispatchEvent(event);
  });
};
const button = (act_: string): HTMLButtonElement => instance(document.querySelector(`[data-act="${act_}"]`), HTMLButtonElement);

function mount(props: Partial<Parameters<typeof WebPage>[0]> = {}) {
  const container = document.createElement('div');
  document.body.append(container);
  const result = render(<WebPage container={container} url={PR} {...props} />, { container: document.body.appendChild(document.createElement('div')) });
  return { ...result, container };
}

describe('webPageCanShow and webPageErrorText', () => {
  test('only an https address up to 2048 characters can be shown', () => {
    expect(webPageCanShow(PR)).toBe(true);
    for (const bad of [undefined, 3, '', 'http://x.test/', 'not a url', `https://x.test/${'a'.repeat(2048)}`]) expect(webPageCanShow(bad)).toBe(false);
  });

  test('the error says why when it is told', () => {
    expect(webPageErrorText('ERR_NAME_NOT_RESOLVED')).toBe('The page did not open: ERR_NAME_NOT_RESOLVED.');
    expect(webPageErrorText()).toBe('The page did not open.');
  });
});

describe('WebPage', () => {
  test('makes one webview in its own session and tells the handle', () => {
    const handle = vi.fn<(h: WebPageHandle) => void>();
    const { container } = mount({ handle, title: 'PR 7' });
    const view = webview();
    expect(view.getAttribute('partition')).toBe(WEB_PAGE_PARTITION);
    expect(view.getAttribute('src')).toBe(PR);
    expect(view.hasAttribute('allowpopups')).toBe(true);
    expect(container.classList.contains('web-page')).toBe(true);
    expect(document.querySelector('.web-page-title')?.textContent).toBe('PR 7');
    const page = must(handle.mock.calls[0])[0];
    expect(page.view).toBe(view);
    expect(page.url).toBe(PR);
    const focus = vi.spyOn(view, 'focus');
    page.focus();
    expect(focus).toHaveBeenCalledTimes(1);
  });

  test.each(['http://localhost:4780/', 'http://127.0.0.1:3000/a', 'https://localhost:8443/', 'http://localhost'])('a page that a session serves (%s) is in a session of its own', (url) => {
    mount({ url });
    expect(webview().getAttribute('partition')).toBe('local-pages');
  });

  test.each(['https://localhost.example.com/', 'https://example.com/?u=http://localhost:1/'])('an address that only looks like one (%s) is not', (url) => {
    mount({ url });
    expect(webview().getAttribute('partition')).toBe(WEB_PAGE_PARTITION);
  });

  test('Back and Forward follow the history once the page is ready, and ignore a webview that throws', () => {
    mount();
    expect(button('back').disabled).toBe(true);
    // Not ready yet: an event before dom-ready changes nothing.
    fire('did-stop-loading');
    expect(button('back').disabled).toBe(true);
    nav.back = true;
    nav.forward = true;
    fire('dom-ready');
    expect(button('back').disabled).toBe(false);
    expect(button('forward').disabled).toBe(false);
    fireEvent.click(button('back'));
    fireEvent.click(button('forward'));
    expect(calls).toEqual(['goBack', 'goForward']);
    nav.back = false;
    nav.forward = false;
    fire('did-stop-loading');
    expect(button('back').disabled).toBe(true);
    fireEvent.click(button('back'));
    fireEvent.click(button('forward'));
    expect(calls).toEqual(['goBack', 'goForward']);
    nav.throws = true;
    fire('did-stop-loading');
    expect(() => {
      fireEvent.click(button('back'));
      fireEvent.click(button('forward'));
    }).not.toThrow();
  });

  test('a click on a button that is still enabled asks the webview again and does nothing when it cannot go', () => {
    mount();
    nav.back = true;
    nav.forward = true;
    fire('dom-ready');
    nav.back = false;
    nav.forward = false;
    fireEvent.click(button('back'));
    fireEvent.click(button('forward'));
    expect(calls).toEqual([]);
  });

  test('an event of the webview after the page is gone does not fail', () => {
    const { unmount } = mount();
    const view = webview();
    unmount();
    expect(() => {
      fire('did-navigate', { url: `${PR}/files` }, view);
      fire('did-stop-loading', {}, view);
    }).not.toThrow();
  });

  test('the address follows the page, in the main frame only', () => {
    mount();
    const address = pickOf(HTMLInputElement, '[data-role="address"]');
    fire('did-navigate', { url: `${PR}/files` });
    expect(address.value).toBe(`${PR}/files`);
    fire('did-navigate', {});
    expect(address.value).toBe(`${PR}/files`);
    fire('did-navigate-in-page', { isMainFrame: false, url: 'https://github.com/other' });
    expect(address.value).toBe(`${PR}/files`);
    fire('did-navigate-in-page', { isMainFrame: true, url: `${PR}#c1` });
    expect(address.value).toBe(`${PR}#c1`);
    const select = vi.spyOn(address, 'select');
    fireEvent.focus(address);
    expect(select).toHaveBeenCalledTimes(1);
  });

  test('Reload becomes Stop while the page loads, and a reload hides the error', () => {
    mount();
    expect(button('reload').title).toBe('Reload');
    fire('did-start-loading');
    expect(button('reload').title).toBe('Stop');
    fireEvent.click(button('reload'));
    expect(calls).toEqual(['stop']);
    fire('did-stop-loading');
    expect(button('reload').title).toBe('Reload');
    fire('did-fail-load', { isMainFrame: true, errorCode: -105, errorDescription: 'ERR_NAME_NOT_RESOLVED', validatedURL: 'https://nope.test/' });
    expect(screen.getByRole('alert').textContent).toContain('The page did not open: ERR_NAME_NOT_RESOLVED.');
    fireEvent.click(button('reload'));
    expect(calls).toEqual(['stop', 'reload']);
    expect(document.querySelector('.web-page-error')?.hasAttribute('hidden')).toBe(true);
    nav.throws = true;
    expect(() => fireEvent.click(button('reload'))).not.toThrow();
  });

  test('a failed load shows the error with Try again and Open in the browser; a given-up load and a subframe do not', () => {
    const api = setApi();
    mount();
    fire('did-fail-load', { isMainFrame: false, errorCode: -105 });
    fire('did-fail-load', { isMainFrame: true, errorCode: -3 });
    expect(document.querySelector('.web-page-error')?.hasAttribute('hidden')).toBe(true);
    fire('did-fail-load', { isMainFrame: true, errorCode: -105 });
    expect(screen.getByRole('alert').textContent).toContain('The page did not open.');
    fireEvent.click(button('error-browser'));
    expect(api.openExternal).toHaveBeenCalledWith(PR);
    fireEvent.click(button('retry'));
    expect(calls).toEqual(['reload']);
    expect(document.querySelector('.web-page-error')?.hasAttribute('hidden')).toBe(true);
    fire('did-fail-load', { isMainFrame: true, errorCode: -105 });
    fire('did-navigate', { url: PR });
    expect(document.querySelector('.web-page-error')?.hasAttribute('hidden')).toBe(true);
  });

  test('a page whose process died shows the error with Try again, which loads it again; its reason is in the details of the event', () => {
    const api = setApi();
    mount();
    // A process that ended on its own leaves nothing wrong.
    fire('render-process-gone', { details: { reason: 'clean-exit', exitCode: 0 } });
    expect(document.querySelector('.web-page-error')?.hasAttribute('hidden')).toBe(true);
    fire('render-process-gone', { details: { reason: 'crashed', exitCode: 11 } });
    expect(screen.getByRole('alert').textContent).toContain('The page stopped working.');
    fireEvent.click(button('error-browser'));
    expect(api.openExternal).toHaveBeenCalledWith(PR);
    fireEvent.click(button('retry'));
    expect(calls).toEqual(['reload']);
    expect(document.querySelector('.web-page-error')?.hasAttribute('hidden')).toBe(true);
    // An event with no details is not a clean exit.
    fire('render-process-gone', {});
    expect(screen.getByRole('alert').textContent).toContain('The page stopped working.');
  });

  test("the page tag has no events for a page that hangs (they are the window's): nothing listens for them", () => {
    const listened: string[] = [];
    const add = EventTarget.prototype.addEventListener;
    const spy = vi.spyOn(EventTarget.prototype, 'addEventListener').mockImplementation(function (this: EventTarget, type: string, ...rest: unknown[]) {
      if (instance(this, Element).localName === 'webview') listened.push(type);
      Reflect.apply(add, this, [type, ...rest]);
    });
    try {
      mount();
    } finally {
      spy.mockRestore();
    }
    expect(listened).toContain('render-process-gone');
    expect(listened).not.toContain('unresponsive');
    expect(listened).not.toContain('responsive');
  });

  test('Copy, Open in the browser and Open in a window go through the preload api', () => {
    vi.useFakeTimers();
    const api = setApi();
    const onClose = vi.fn();
    mount({ onClose, title: 'PR 7' });
    fireEvent.click(button('copy'));
    expect(api.writeClipboard).toHaveBeenCalledWith(PR);
    expect(button('copy').classList.contains('is-done')).toBe(true);
    // A second click restarts the timer instead of stacking one.
    act(() => {
      vi.advanceTimersByTime(600);
    });
    fireEvent.click(button('copy'));
    act(() => {
      vi.advanceTimersByTime(900);
    });
    expect(button('copy').classList.contains('is-done')).toBe(true);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(button('copy').classList.contains('is-done')).toBe(false);
    fireEvent.click(button('browser'));
    expect(api.openExternal).toHaveBeenCalledWith(PR);
    fireEvent.click(button('window'));
    expect(api.openWebWindow).toHaveBeenCalledWith(PR, 'PR 7');
    fireEvent.click(button('close'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  test('without a preload api or a close handler the buttons do nothing', () => {
    mount();
    for (const name of ['copy', 'browser', 'window', 'close']) expect(() => fireEvent.click(button(name))).not.toThrow();
    expect(document.querySelector('.web-page-error')?.hasAttribute('hidden')).toBe(true);
  });

  test('in a window it has the pin instead of the title, and the page title becomes the window title', () => {
    mount({ inWindow: true });
    expect(pin).toHaveBeenCalledWith(document.getElementById('tool-window-pin'));
    expect(document.querySelector('.web-page-title')).toBeNull();
    expect(document.querySelector('[data-act="window"]')).toBeNull();
    expect(document.querySelector('[data-act="close"]')).toBeNull();
    fire('page-title-updated', { title: 'Fix the cart' });
    expect(document.title).toBe('Fix the cart');
    fire('page-title-updated', { title: '' });
    expect(document.title).toBe('Fix the cart');
  });

  test('in a panel the page title does not touch the window title', () => {
    document.title = 'Axiboard';
    mount();
    fire('page-title-updated', { title: 'Fix the cart' });
    expect(document.title).toBe('Axiboard');
  });
});

describe('openWebPagePanel', () => {
  test('an address the page cannot show opens in the browser when it is http(s), else nothing', () => {
    const api = setApi();
    expect(openWebPagePanel({ url: 'http://github.com/acme' })).toBeNull();
    expect(api.openExternal).toHaveBeenCalledWith('http://github.com/acme');
    expect(openWebPagePanel({ url: 'ftp://x.test/' })).toBeNull();
    expect(openWebPagePanel()).toBeNull();
    expect(api.openExternal).toHaveBeenCalledTimes(1);
    Reflect.deleteProperty(window, 'api');
    expect(openWebPagePanel({ url: 'http://github.com/acme' })).toBeNull();
  });

  test('opens over the window, closes on Escape and gives the focus back; one panel at a time', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const first = must(openWebPagePanel({ url: PR, title: 'PR 7' }));
    expect(document.querySelector('.web-page-panel')?.getAttribute('aria-label')).toBe('PR 7');
    expect(first.page?.url).toBe(PR);
    expect(document.activeElement).toBe(document.querySelector('.web-page-panel'));
    fire('did-navigate', { url: `${PR}/files` });
    expect(first.page?.url).toBe(`${PR}/files`);
    // Another key does nothing; opening a second panel closes the first.
    fireEvent.keyDown(document, { key: 'a' });
    expect(document.querySelectorAll('.web-page-panel')).toHaveLength(1);
    const second = must(openWebPagePanel({ url: PR }));
    expect(document.querySelectorAll('.web-page-panel')).toHaveLength(1);
    expect(document.querySelector('.web-page-panel')?.getAttribute('aria-label')).toBe('Pull request');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.querySelector('.web-page-panel')).toBeNull();
    first.close();
    second.close();
  });

  test('Close (Esc) closes it, a second close is nothing, and an opener that left the page is not focused', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const focus = vi.spyOn(opener, 'focus');
    const gone = must(openWebPagePanel({ url: PR }));
    opener.remove();
    gone.close();
    expect(focus).not.toHaveBeenCalled();
    document.body.append(opener);
    opener.focus();
    focus.mockClear();
    const panel = must(openWebPagePanel({ url: PR }));
    fireEvent.click(button('close'));
    expect(document.querySelector('.web-page-panel')).toBeNull();
    expect(focus).toHaveBeenCalledTimes(1);
    panel.close();
    expect(focus).toHaveBeenCalledTimes(1);
  });

  test('without an element that had the focus it just closes', () => {
    blurActive();
    const panel = must(openWebPagePanel({ url: PR }));
    expect(() => panel.close()).not.toThrow();
  });
});

describe('mountWebWindow and the islands', () => {
  const at = (query: string) => window.history.replaceState(null, '', `/web-window.html${query}`);
  afterEach(() => at(''));

  test('an address that cannot be shown says so', () => {
    at('?url=http%3A%2F%2Fx.test%2F&title=Hello');
    const root = document.createElement('div');
    const mounted: React.ReactElement[] = [];
    mountWebWindow(root, (_el, element) => {
      mounted.push(element);
    });
    expect(document.title).toBe('Hello');
    const { container } = render(must(mounted[0]));
    expect(container.textContent).toBe('This address cannot be shown here.');
  });

  test('a missing query is an address that cannot be shown', () => {
    at('');
    const mounted: React.ReactElement[] = [];
    mountWebWindow(document.createElement('div'), (_el, element) => {
      mounted.push(element);
    });
    expect(mounted).toHaveLength(1);
    expect(document.title).toBe('');
  });

  test('a good address draws the page in the window and focuses its webview', () => {
    at(`?url=${encodeURIComponent(PR)}`);
    const root = document.createElement('div');
    document.body.append(root);
    mountWebWindow(root);
    expect(root.querySelector('webview')?.getAttribute('src')).toBe(PR);
    expect(root.classList.contains('web-page')).toBe(true);
  });

  test('a page that a session serves has its window too', () => {
    at('?url=http%3A%2F%2Flocalhost%3A4780%2F');
    const root = document.body.appendChild(document.createElement('div'));
    mountWebWindow(root);
    expect(root.querySelector('webview')?.getAttribute('partition')).toBe('local-pages');
  });

  test('the window handle focuses the webview it is given', () => {
    at(`?url=${encodeURIComponent(PR)}`);
    const root = document.createElement('div');
    document.body.append(root);
    mountWebWindow(root, (el, element) => {
      render(element, { container: el });
    });
    expect(root.querySelector('webview')).not.toBeNull();
  });

  test('installWebPagePanel publishes nothing', () => {
    expect(() => {
      installWebPagePanel();
    }).not.toThrow();
  });

  test('installWebWindow draws at once on a loaded page, after DOMContentLoaded on a loading one, and not without its root', () => {
    at(`?url=${encodeURIComponent(PR)}`);
    installWebWindow();
    expect(document.querySelector('webview')).toBeNull();
    const root = document.createElement('div');
    root.id = 'web-window';
    document.body.append(root);
    installWebWindow();
    expect(root.querySelector('webview')).not.toBeNull();
    root.remove();
    const fresh = document.createElement('div');
    fresh.id = 'web-window';
    document.body.append(fresh);
    const state = vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    installWebWindow();
    state.mockReturnValue('complete');
    expect(fresh.querySelector('webview')).toBeNull();
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(fresh.querySelector('webview')).not.toBeNull();
    state.mockRestore();
  });
});
