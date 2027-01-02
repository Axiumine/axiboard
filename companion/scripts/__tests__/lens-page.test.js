// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import { isModule, linkedModule } from '../lens-page/linking';

// The page that shows the Lens loads each of its files as a blob: what a file says of the others is written again.

const urlOf = jest.fn(async (path) => `blob:${path}`);
const linked = (text, path = '/assets/index.js') => linkedModule(text, path, urlOf);

describe('a file of the Lens', () => {
  it('names the others by the address they have in the page', async () => {
    expect(await linked('import{a as b}from"./x-1.js";import "./y.js";export{c}from\'../z.js\';const s="from here";')).toBe('import{a as b}from"blob:/assets/x-1.js";import"blob:/assets/y.js";export{c}from"blob:/z.js";const s="from here";');
  });

  it('asks the page for the parts it needs later, wherever it names them from', async () => {
    expect(await linked('const l=()=>import("./yaml-C6.js");', '/assets/deep/a.js')).toBe('const l=()=>__axLensImport("/assets/deep/yaml-C6.js");');
  });

  it('believes that it is where the Lens is', async () => {
    expect(await linked('new Worker(new URL("/assets/w.js",import.meta.url))')).toBe('new Worker(new URL("/assets/w.js","http://lens.invalid/assets/index.js"))');
  });

  it('is left alone where it names a package or a text that only looks like a file', async () => {
    const text = 'const a="import(\'left-pad\')";import("https://example.com/a.js");';
    expect(await linked(text)).toBe(text);
  });
});

it('a file that names no other can run as a plain script, as a worker in a frame with no origin has to', () => {
  expect(isModule('const a=1;self.onmessage=()=>{}')).toBe(false);
  for (const text of ['import{a}from"blob:x";', 'const a=1;export{a as b};', 'export default 1', 'new URL("x",import.meta.url)', 'a;import("blob:x")']) expect(isModule(text)).toBe(true);
});
