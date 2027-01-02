// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a file of the Lens says of the others, written again for a page where they have no address: they are found as Vite
// writes them.

/** The address the Lens believes it is at. Nothing answers there: what begins with it goes to the app. */
export const ORIGIN = 'http://lens.invalid';
/** The function of the page that brings a part when it is asked for. */
export const IMPORT = '__axLensImport';

const DYNAMIC = /\bimport\((["'])(\.{0,2}\/[\w./-]+\.js)\1\)/g;
const STATIC = /\b(from|import)\s*(["'])(\.{0,2}\/[\w./-]+\.js)\2/g;
const OWN_ADDRESS = /\bimport\.meta\.url\b/g;
/** Whether a text can only run as a module. */
const IS_MODULE = /(?:^|[;\n}])\s*(?:import\b\s*[\w*{"']|export\b\s*[\w*{])|\bimport\.meta\b|\bimport\(/;
export const isModule = (text: string): boolean => IS_MODULE.test(text);

export const near = (address: string, path: string): string => new URL(address, ORIGIN + path).pathname;

/** `text` with each match of `pattern` replaced by what `make` gives for it. */
export async function replaced(text: string, pattern: RegExp, make: (match: RegExpMatchArray) => Promise<string>): Promise<string> {
  const found = [...text.matchAll(pattern)];
  const now = await Promise.all(found.map(make));
  let at = 0;
  return text.replace(pattern, () => now[at++] ?? '');
}

/** A module with each file it names at the address `urlOf` gives, those it asks for later through the page, and its own address as the Lens has it. */
export function linkedModule(text: string, path: string, urlOf: (path: string) => Promise<string>): Promise<string> {
  const own = text.replace(DYNAMIC, (_whole, _quote, file: string) => `${IMPORT}(${JSON.stringify(near(file, path))})`).replace(OWN_ADDRESS, JSON.stringify(ORIGIN + path));
  return replaced(own, STATIC, async (match) => `${match[1]}${JSON.stringify(await urlOf(near(match[3] ?? '', path)))}`);
}
