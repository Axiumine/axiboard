// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a page finds in a browser and has not here, as it has no address and no way to the network: the files it asks for
// while it runs, and a storage, which lasts as long as it is looked at.
import { fileAddress, fileOf, ownPath } from './files';
import { setFiles } from './prepare';

export type Stores = { local: Record<string, string>; session: Record<string, string> };

/** A storage whose values are also its members, as in a browser. */
function storage(held: Record<string, string>): Storage {
  const methods: Record<string, unknown> = {
    getItem: (key: string) => (Object.hasOwn(held, key) ? held[key] : null),
    setItem: (key: string, value: unknown) => void (held[key] = String(value)),
    removeItem: (key: string) => void delete held[key],
    clear: () => Object.keys(held).forEach((key) => delete held[key]),
    key: (at: number) => Object.keys(held)[at] ?? null,
  };
  return new Proxy(held, {
    get: (_held, name) => (name === 'length' ? Object.keys(held).length : (methods[String(name)] ?? held[String(name)])),
    set: (_held, name, value) => Reflect.set(held, name, String(value)),
  }) as unknown as Storage;
}

function giveStorage(stores: Stores): void {
  for (const [name, held] of [
    ['localStorage', stores.local],
    ['sessionStorage', stores.session],
  ] as const)
    Object.defineProperty(window, name, { configurable: true, value: storage(held) });
}

function giveFetch(): void {
  const net = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const path = ownPath(input instanceof Request ? input.url : String(input));
    if (path === null) return net(input, init);
    const file = await fileOf(path);
    return file ? new Response(file, { headers: { 'content-type': file.type } }) : new Response(null, { status: 404 });
  };
  const nothing = URL.createObjectURL(new Blob([]));
  window.XMLHttpRequest = class extends XMLHttpRequest {
    #own: { method: string; path: string } | null = null;
    override open(method: string, address: string | URL, ...rest: unknown[]): void {
      const path = ownPath(String(address));
      this.#own = path === null ? null : { method, path };
      Reflect.apply(super.open, this, [method, path === null ? address : nothing, ...rest]);
    }
    override send(body?: XMLHttpRequestBodyInit | null): void {
      const own = this.#own;
      if (!own) super.send(body);
      // A file that is not there has an address that leads nowhere: the page hears an error.
      else void fileOf(own.path).then((file) => (super.open('GET', file ? URL.createObjectURL(file) : 'blob:null/none'), super.send()));
    }
  };
}

/** An address given to an element by a script waits for its file. */
function giveSetters(): void {
  const setters: [object, string][] = [
    [HTMLImageElement.prototype, 'src'],
    [HTMLScriptElement.prototype, 'src'],
    [HTMLMediaElement.prototype, 'src'],
    [HTMLSourceElement.prototype, 'src'],
    [HTMLLinkElement.prototype, 'href'],
  ];
  for (const [kind, name] of setters) {
    const usual = Object.getOwnPropertyDescriptor(kind, name)!;
    Object.defineProperty(kind, name, {
      ...usual,
      set(this: Element, value: unknown) {
        const path = ownPath(String(value));
        if (path === null) usual.set!.call(this, value);
        else void fileAddress(path).then((address) => usual.set!.call(this, address ?? value));
      },
    });
  }
}

/** What the page has for as long as it is looked at. */
export function giveStandIns(stores: Stores): void {
  giveStorage(stores);
  giveFetch();
  giveSetters();
  // An address in the history would be of another place than the one the page is really at.
  for (const name of ['pushState', 'replaceState'] as const) {
    const usual = history[name].bind(history);
    history[name] = (state: unknown) => usual(state, '');
  }
}

/** What comes into the page later, by its text. */
export function watchFiles(): void {
  const look = (node: Node) => {
    if (node instanceof Element) for (const element of [node, ...node.querySelectorAll('*')]) void setFiles(element, document.baseURI);
  };
  new MutationObserver((changes) => {
    for (const { type, target, addedNodes } of changes) {
      if (type === 'attributes') void setFiles(target as Element, document.baseURI);
      else addedNodes.forEach(look);
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'srcset', 'poster', 'style'] });
}
