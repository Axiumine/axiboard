// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files beside a page: asked of the app, which reads them from the page's project on the computer, and given to the page
// as addresses of its own (blobs). A page can name its files in many ways; every one comes here.

/** Where the page believes it is. No such host can ever exist, so an address that gets past us reaches nobody. */
export const ORIGIN = 'https://page.axiboard.invalid';

export type Answer = { type: string; pieces: string[] } | null;

const waiting = new Map<number, (answer: Answer) => void>();
const files = new Map<string, Promise<Blob | null>>();
const addresses = new Map<string, Promise<string | null>>();
let lastId = 0;

/** Says something to the app. */
export const tell = (message: object): void => (window as unknown as { ReactNativeWebView: { postMessage(text: string): void } }).ReactNativeWebView.postMessage(JSON.stringify(message));

/** The app's answer to a file asked for. */
export function answered(id: number, answer: Answer): void {
  waiting.get(id)?.(answer);
  waiting.delete(id);
}

const bytesOf = (base64: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));

function ask(path: string): Promise<Blob | null> {
  const id = ++lastId;
  return new Promise<Answer>((resolve) => {
    waiting.set(id, resolve);
    tell({ op: 'file', id, path });
  }).then((answer) => answer && new Blob(answer.pieces.map(bytesOf), { type: answer.type }));
}

/** A file of the page's project, asked for once; null when it is not there, or is not one a page may have. */
export function fileOf(path: string): Promise<Blob | null> {
  const known = files.get(path);
  if (known) return known;
  const asked = ask(path);
  files.set(path, asked);
  return asked;
}

/** The path of an address of the page's own, as `from` (the address of the page, or of a style or script of it) reads it; null for any other. */
export function ownPath(address: string, from: string = document.baseURI): string | null {
  try {
    const url = new URL(address, from);
    return url.origin === ORIGIN ? decodeURIComponent(url.pathname.slice(1)) : null;
  } catch {
    return null;
  }
}

export const addressOf = (path: string): string => `${ORIGIN}/${path.split('/').map(encodeURIComponent).join('/')}`;

/** `text` with each thing `pattern` finds in it replaced by what `of` gives for it, or left as it is. */
async function replaced(text: string, pattern: RegExp, of: (match: RegExpMatchArray) => Promise<string | null>): Promise<string> {
  const matches = [...text.matchAll(pattern)];
  const news = await Promise.all(matches.map(of));
  let at = 0;
  let out = '';
  matches.forEach((match, i) => {
    out += text.slice(at, match.index) + (news[i] ?? match[0]);
    at = match.index + match[0].length;
  });
  return out + text.slice(at);
}

/** A style with the addresses of its pictures, its fonts and the styles it takes in. */
export const styleText = (css: string, from: string): Promise<string> =>
  replaced(css, /url\(\s*(["']?)([^"')]+)\1\s*\)|@import\s+(["'])([^"']+)\3/g, async (match) => {
    const path = ownPath((match[2] ?? match[4] ?? '').trim(), from);
    const address = path === null ? null : await fileAddress(path);
    return address && (match[4] ? `@import "${address}"` : `url("${address}")`);
  });

/** A module with the addresses of those it imports. An import made while it runs goes through the page's own. */
export async function moduleText(code: string, from: string, seen: readonly string[] = []): Promise<string> {
  const still = await replaced(code, /(\bfrom\s*|\bimport\s*)(["'])([^"']+)\2/g, async (match) => {
    const path = /^(\.{0,2}\/|https?:)/.test(match[3]!) ? ownPath(match[3]!, from) : null;
    const address = path === null || seen.includes(path) ? null : await moduleAddress(path, [...seen, path]);
    return address && `${match[1]}"${address}"`;
  });
  return still.replace(/\bimport\s*\((?!\s*\))/g, `axiboardFile.load(${JSON.stringify(from)}, `);
}

const made = (text: string, type: string): string => URL.createObjectURL(new Blob([text], { type }));

export async function moduleAddress(path: string, seen: readonly string[] = [path]): Promise<string | null> {
  const file = await fileOf(path);
  return file && made(await moduleText(await file.text(), addressOf(path), seen), 'text/javascript');
}

async function makeAddress(path: string): Promise<string | null> {
  const file = await fileOf(path);
  if (!file) return null;
  return file.type === 'text/css' ? made(await styleText(await file.text(), addressOf(path)), 'text/css') : URL.createObjectURL(file);
}

/** The address the page can use for one of its files. */
export function fileAddress(path: string): Promise<string | null> {
  const known = addresses.get(path);
  if (known) return known;
  // Put down before it is read: two styles that take each other in would wait for ever.
  const address = makeAddress(path);
  addresses.set(path, address);
  return address;
}
