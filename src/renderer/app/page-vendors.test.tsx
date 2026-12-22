// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The registry of the libraries a page has (page-vendors.ts). vitest.config.mts gives every import of it the stand-in that
// binds it to a test's window and re-exports the real functions: each test here puts the registry in the state it tests.
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { partly } from '../../../testing/stand-in';
import { bindPageVendors, pageDomPurify, pageEditor, pageMarked, pageProjectOpener, setPageVendors } from './page-vendors';
import type { EditorApi } from './page-vendors';

beforeEach(() => {
  bindPageVendors(null);
});

afterEach(() => {
  bindPageVendors(null);
});

describe('what the islands entry installs', () => {
  test('a page without them has none, and installing adds to what is there instead of replacing it', () => {
    expect(pageEditor()).toBeNull();
    expect(pageMarked()).toBeNull();
    expect(pageDomPurify()).toBeNull();
    expect(pageProjectOpener()).toBeNull();

    const marked = { parse: (text: string) => `<p>${text}</p>` };
    setPageVendors({ marked });
    const editor = partly<EditorApi>({ cmGetText: () => 'text' });
    setPageVendors({ editor });
    const domPurify = { sanitize: (html: string) => html };
    const selectProject = () => {};
    setPageVendors({ domPurify, selectProject });
    expect(pageMarked()).toBe(marked);
    expect(pageEditor()).toBe(editor);
    expect(pageDomPurify()).toBe(domPurify);
    expect(pageProjectOpener()).toBe(selectProject);
  });
});

describe('a test world that is bound to it', () => {
  test('reads the names of the world at every call, and a name it leaves out is absent from the page', () => {
    const world: Record<string, unknown> = { createCodeEditor: () => 'editor', marked: { parse: () => 'a' }, DOMPurify: { sanitize: (html: string) => html } };
    bindPageVendors(() => world);
    expect(pageEditor()).toBe(world);
    expect(pageMarked()).toBe(world.marked);
    expect(pageDomPurify()).toBe(world.DOMPurify);
    expect(pageProjectOpener()).toBeNull();

    world.selectProject = () => {};
    world.marked = undefined;
    world.DOMPurify = undefined;
    expect(pageProjectOpener()).toBe(world.selectProject);
    expect(pageMarked()).toBeNull();
    expect(pageDomPurify()).toBeNull();

    bindPageVendors(null);
    expect(pageMarked()).not.toBe(world.marked);
  });
});
