// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page that shows the Lens, codebase-memory-mcp's own web page, on a device. The Lens listens on the computer alone, at
// 127.0.0.1: here it is put together from what the app brings of it, and everything it asks for goes the same way. The app
// calls window.axLens through injectJavaScript, and the page answers with postMessage:
//   ready                                the page can begin
//   ask { id, method, path, body }       a request for the Lens on the computer
//   shown                                the Lens is on screen
//   failed { message }                   it is not
//   copy { text }, open { url }          what a page alone cannot do
import { answers, ask, pathOf, post } from './channel';
import { addStyles, moduleOf, takeOver } from './modules';

/** So long after its scripts ran, a page with nothing on it is a Lens that did not start. */
const EMPTY_MS = 30_000;

const addressOf = (input: RequestInfo | URL): string => (typeof input === 'object' && 'url' in input ? input.url : String(input));

function takeFetch(): void {
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const address = addressOf(input);
    const path = pathOf(address);
    // Nothing else is reached from here: the page's own policy refuses it too.
    if (path === null) return real(input, init);
    const sent = typeof input === 'object' && 'url' in input ? input : null;
    const body = init?.body ?? (sent && sent.method !== 'GET' ? await sent.text() : undefined);
    return ask(path, init?.method ?? sent?.method, body === undefined || body === null ? undefined : String(body), init?.signal);
  };
}

/** A page that may keep nothing (Axiboard Remote's frame) keeps it while it is open. */
function takeStorage(): void {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    try {
      window[name].getItem('');
    } catch {
      const kept = new Map<string, string>();
      const storage = {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => void kept.set(key, String(value)),
        removeItem: (key: string) => void kept.delete(key),
        clear: () => kept.clear(),
        key: (at: number) => [...kept.keys()][at] ?? null,
        get length() {
          return kept.size;
        },
      };
      Object.defineProperty(window, name, { value: storage });
    }
  }
}

function takeWaysOut(): void {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => post({ type: 'copy', text: String(text) }), readText: async () => '' } });
  const leave = (address: string): void => {
    if (/^https?:/.test(address) && pathOf(address) === null) post({ type: 'open', url: address });
  };
  window.open = (address) => {
    leave(String(address ?? ''));
    return null;
  };
  document.addEventListener(
    'click',
    (event) => {
      const link = (event.target as Element | null)?.closest?.('a[href]');
      if (!link || event.defaultPrevented) return;
      const href = link.getAttribute('href') ?? '';
      if (/^https?:/.test(href)) {
        event.preventDefault();
        leave(href);
      }
    },
    true,
  );
}

function fail(error: unknown): void {
  post({ type: 'failed', message: error instanceof Error ? error.message : String(error) });
}

/** Says when the Lens drew something, or that it did not. */
function watch(root: Element): void {
  const timer = setTimeout(() => fail('The Lens did not start'), EMPTY_MS);
  const look = new MutationObserver(() => {
    if (!root.firstElementChild) return;
    clearTimeout(timer);
    look.disconnect();
    post({ type: 'shown' });
  });
  look.observe(root, { childList: true });
}

/** The Lens is drawn for a computer, and below this width its bars do not fit: a narrower screen shows it smaller, to zoom in. */
const NARROWEST = 560;

function fitWidth(): void {
  const fit = () => document.querySelector('meta[name="viewport"]')?.setAttribute('content', `width=${screen.width < NARROWEST ? NARROWEST : 'device-width'}, maximum-scale=5`);
  fit();
  screen.orientation?.addEventListener('change', fit);
}

/** Its own page, read for what it is made of: the root it draws in, its styles and its script. */
async function begin(search: string): Promise<void> {
  // The Lens reads the project and the view from its address.
  window.history.replaceState(null, '', search);
  const own = new DOMParser().parseFromString(await (await ask('/')).text(), 'text/html');
  const script = own.querySelector('script[type="module"][src]')?.getAttribute('src');
  const root = own.body.querySelector('#root') ?? own.body.firstElementChild;
  if (!script || !root) throw new Error('This is not the page of a Lens that Axiboard knows');
  document.body.replaceChildren(document.adoptNode(root));
  watch(root);
  await Promise.all([...own.querySelectorAll('link[rel="stylesheet"][href]')].map((link) => addStyles(pathOf(link.getAttribute('href') ?? '') ?? '/')));
  await import(await moduleOf(pathOf(script) ?? '/'));
}

fitWidth();
takeFetch();
takeStorage();
takeWaysOut();
takeOver();
Object.assign(window, { axLens: { ...answers, open: (search: string) => void begin(search).catch(fail) } });
post({ type: 'ready' });
