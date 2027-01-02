// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The modules, the styles and the workers of the Lens, which its page cannot load from an address: each is asked for as text
// and made a blob.
import { ask, pathOf } from './channel';
import { IMPORT, isModule, linkedModule, near, replaced } from './linking';

const IN_STYLES = /url\((["']?)((?:\.{0,2}\/)[^"')]+)\1\)/g;

/** By path: each is made once, so that two files that name one share it. */
const made = new Map<string, Promise<string>>();

async function answerOf(path: string): Promise<Response> {
  const answer = await ask(path);
  if (!answer.ok) throw new Error(`The Lens did not give ${path} (${answer.status})`);
  return answer;
}

/** The files that name no other. A frame with no origin of its own starts no module as a worker, and these need not be one. */
const standsAlone = new Set<string>();

async function moduleAt(path: string): Promise<string> {
  const linked = await linkedModule(await (await answerOf(path)).text(), path, moduleOf);
  if (!isModule(linked)) standsAlone.add(path);
  return URL.createObjectURL(new Blob([linked], { type: 'text/javascript' }));
}

/** The blob of a module, with those it names. */
export function moduleOf(path: string): Promise<string> {
  const known = made.get(path);
  if (known) return known;
  const coming = moduleAt(path);
  made.set(path, coming);
  return coming;
}

async function stylesAt(path: string): Promise<void> {
  const text = await (await answerOf(path)).text();
  const style = document.createElement('style');
  style.textContent = await replaced(text, IN_STYLES, async (match) => `url(${URL.createObjectURL(await (await answerOf(near(match[2] ?? '', path))).blob())})`);
  document.head.append(style);
}

const styled = new Map<string, Promise<void>>();

/** A stylesheet put in the page once, its fonts and pictures with it. */
export function addStyles(path: string): Promise<void> {
  const known = styled.get(path) ?? stylesAt(path);
  styled.set(path, known);
  return known;
}

/** What Vite puts in the head before a part of the page: the styles it waits for, and the modules it only hurries. */
function takeLinks(): void {
  const append = document.head.appendChild.bind(document.head);
  document.head.appendChild = <T extends Node>(node: T): T => {
    const path = node instanceof HTMLLinkElement ? pathOf(node.getAttribute('href') ?? '') : null;
    if (path === null) return append(node);
    const coming = (node as unknown as HTMLLinkElement).rel === 'stylesheet' ? addStyles(path) : Promise.resolve();
    coming.then(
      () => node.dispatchEvent(new Event('load')),
      () => node.dispatchEvent(new Event('error')),
    );
    return node;
  };
}

/** A worker of the Lens: it is there at once, and what it is told waits until its file came. */
function workerOf(Real: typeof Worker): typeof Worker {
  const TOLD = ['message', 'messageerror', 'error'] as const;
  class LensWorker extends EventTarget {
    onmessage: ((event: MessageEvent) => void) | null = null;
    onmessageerror: ((event: MessageEvent) => void) | null = null;
    onerror: ((event: ErrorEvent) => void) | null = null;
    private real: Worker | null = null;
    private waiting: [message: unknown, options: StructuredSerializeOptions | Transferable[] | undefined][] = [];
    private hasEnded = false;

    constructor(address: string | URL, options?: WorkerOptions) {
      super();
      const path = pathOf(String(address));
      (path === null ? Promise.resolve(String(address)) : moduleOf(path)).then(
        (url) => this.start(new Real(url, path !== null && standsAlone.has(path) ? { ...options, type: 'classic' } : options)),
        (error: unknown) => this.tell(new ErrorEvent('error', { message: String(error) })),
      );
    }

    private start(real: Worker): void {
      if (this.hasEnded) return real.terminate();
      this.real = real;
      for (const type of TOLD) real.addEventListener(type, (event) => this.tell(type === 'error' ? new ErrorEvent('error', { message: (event as ErrorEvent).message }) : new MessageEvent(type, { data: (event as MessageEvent).data, ports: [...(event as MessageEvent).ports] })));
      for (const [message, options] of this.waiting.splice(0)) real.postMessage(message, options as StructuredSerializeOptions);
    }

    private tell(event: Event): void {
      (this[`on${event.type}` as 'onmessage'] as ((event: Event) => void) | null)?.(event);
      this.dispatchEvent(event);
    }

    postMessage(message: unknown, options?: StructuredSerializeOptions | Transferable[]): void {
      if (this.real) this.real.postMessage(message, options as StructuredSerializeOptions);
      else this.waiting.push([message, options]);
    }

    terminate(): void {
      this.hasEnded = true;
      this.real?.terminate();
    }
  }
  return LensWorker as unknown as typeof Worker;
}

/** From here on the page loads its parts through the app. */
export function takeOver(): void {
  Object.assign(window, { [IMPORT]: async (path: string) => import(await moduleOf(path)), Worker: workerOf(window.Worker) });
  takeLinks();
}
