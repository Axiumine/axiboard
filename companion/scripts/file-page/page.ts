// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page that shows an HTML file of a project (src/components/files/HtmlPreview.tsx). It takes the file from the app, gives
// it the files beside it (files.ts) and writes it in its own place. The page is a stranger's: it has no origin of the app, it
// reaches the network only for what a page takes from it (scripts, styles, pictures, fonts), and where it goes is told to the
// app, which decides.
import { answered, moduleAddress, ORIGIN, ownPath, tell, type Answer } from './files';
import { prepared } from './prepare';
import { giveStandIns, watchFiles, type Stores } from './stand-ins';

type Shown = { html: string; path: string; hash: string; stores: Stores };
/** The Navigation API, where the browser has it. */
type Leaving = Event & { hashChange: boolean; userInitiated: boolean; destination: { url: string } };

let shown: Shown | null = null;

const scrollTo = (hash: string): void => document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();

/** Where the page wants to go: another of its project, or a site, for which only a click of the user counts. */
function leave(address: string, isAsked: boolean): void {
  const url = new URL(address, document.baseURI);
  const path = ownPath(url.href);
  if (path !== null) tell({ op: 'go', path, hash: url.hash, stores: shown?.stores });
  else if (isAsked && /^(https?|mailto):$/.test(url.protocol)) tell({ op: 'open', url: url.href });
}

function onClick(event: MouseEvent): void {
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href], area[href]') : null;
  if (!link || event.defaultPrevented || event.button !== 0) return;
  const address = link.getAttribute('href')!;
  if (/^javascript:/i.test(address)) return;
  event.preventDefault();
  const url = new URL(address, document.baseURI);
  // A place in this page.
  if (url.hash && url.href.split('#')[0] === document.baseURI.split('#')[0]) {
    location.hash = url.hash;
    scrollTo(url.hash);
  } else leave(address, true);
}

/** Listens: writing the page takes away what was listening before. */
function start(): void {
  window.addEventListener('click', onClick);
  // On a computer the app speaks through messages (desktop/src/addresses.ts).
  window.addEventListener('message', (event) => {
    const run = (event.data as { axiboardRun?: unknown } | null)?.axiboardRun;
    if (event.source === parent && parent !== window && typeof run === 'string') (0, eval)(run);
  });
  (window as unknown as { navigation?: EventTarget }).navigation?.addEventListener('navigate', (event) => {
    const { hashChange, userInitiated, destination, cancelable } = event as Leaving;
    if (hashChange || !cancelable || /^(blob|data|javascript|about):/.test(destination.url)) return;
    event.preventDefault();
    leave(destination.url, userInitiated);
  });
  window.open = (address) => (address && leave(String(address), navigator.userActivation?.isActive ?? false), null);
  watchFiles();
  document.addEventListener('DOMContentLoaded', () => {
    tell({ op: 'shown' });
    if (shown?.hash) scrollTo(shown.hash);
  });
}

async function show(next: Shown): Promise<void> {
  shown = next;
  giveStandIns(next.stores);
  const page = await prepared(next.html, next.path, 'axiboardFile.start()');
  document.open();
  document.write(page);
  document.close();
}

/** A module the page imports while it runs. */
async function load(from: string, name: string): Promise<unknown> {
  const path = /^(\.{0,2}\/|https?:)/.test(name) ? ownPath(name, from) : null;
  const address = path === null ? null : await moduleAddress(path);
  return import(address ?? name);
}

Object.assign(window, { axiboardFile: { show: (next: Shown) => void show(next), file: (id: number, answer: Answer) => answered(id, answer), start, load, origin: ORIGIN } });
tell({ op: 'ready' });
