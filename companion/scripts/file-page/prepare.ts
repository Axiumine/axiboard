// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page before it is written: each file it names has an address it can reach.
import { addressOf, fileAddress, moduleAddress, moduleText, ownPath, styleText } from './files';

/** What shows a file by one of its attributes. */
const SHOWN = 'img[src], source[src], video[src], audio[src], track[src], input[type=image][src], video[poster], link[rel~=stylesheet][href], image[href], use[href]';
const NAMES = ['src', 'poster', 'href'] as const;

async function setAddress(element: Element, name: string, from: string): Promise<void> {
  const path = ownPath(element.getAttribute(name) ?? '', from);
  const address = path && (await fileAddress(path));
  if (address) element.setAttribute(name, address);
}

/** "a.png 1x, b.png 2x". */
async function setSources(element: Element, from: string): Promise<void> {
  const choices = (element.getAttribute('srcset') ?? '').split(',').map((choice) => choice.trim().split(/\s+/));
  const found = await Promise.all(choices.map(async ([address = '', ...size]) => [(await fileAddress(ownPath(address, from) ?? '')) ?? address, ...size].join(' ')));
  element.setAttribute('srcset', found.join(', '));
}

async function setScript(script: HTMLScriptElement, from: string): Promise<void> {
  const isModule = script.type === 'module';
  const path = script.hasAttribute('src') ? ownPath(script.getAttribute('src')!, from) : null;
  if (path) {
    const address = await (isModule ? moduleAddress(path) : fileAddress(path));
    if (address) script.setAttribute('src', address);
  } else if (isModule && !script.hasAttribute('src')) script.textContent = await moduleText(script.textContent, from);
}

/** Every file that an element shows, once it is in the page or its address changes. */
export async function setFiles(element: Element, from: string): Promise<void> {
  const jobs: Promise<void>[] = [];
  if (element.matches(SHOWN)) for (const name of NAMES) if (element.hasAttribute(name)) jobs.push(setAddress(element, name, from));
  if (element.matches('img[srcset], source[srcset]')) jobs.push(setSources(element, from));
  const style = element.getAttribute('style');
  if (style?.includes('url(')) jobs.push(styleText(style, from).then((text) => void (text !== style && element.setAttribute('style', text))));
  await Promise.all(jobs);
}

/** The whole page, as it is written in place of this one: `start` runs before anything of its own. */
export async function prepared(html: string, path: string, start: string): Promise<string> {
  const from = addressOf(path);
  const page = new DOMParser().parseFromString(html, 'text/html');
  for (const gone of page.querySelectorAll('base, meta[http-equiv="Content-Security-Policy" i], link[rel~=icon], link[rel~=preload], link[rel~=modulepreload], link[rel~=manifest]')) gone.remove();
  await Promise.all([
    ...[...page.querySelectorAll('*')].map((element) => setFiles(element, from)),
    ...[...page.querySelectorAll('style')].map(async (style) => void (style.textContent = await styleText(style.textContent, from))),
    ...[...page.querySelectorAll<HTMLScriptElement>('script')].map((script) => setScript(script, from)),
  ]);
  const base = page.createElement('base');
  base.href = from;
  const first = page.createElement('script');
  first.textContent = start;
  page.head.prepend(base, first);
  if (!page.querySelector('meta[name=viewport]')) {
    const size = Object.assign(page.createElement('meta'), { name: 'viewport', content: 'width=device-width, initial-scale=1' });
    page.head.append(size);
  }
  return (page.doctype ? '<!DOCTYPE html>' : '') + page.documentElement.outerHTML;
}
