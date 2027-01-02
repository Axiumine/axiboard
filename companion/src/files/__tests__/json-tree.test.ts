// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { isolatedPage } from '../html-preview';
import { jsonRows, readJson } from '../json-tree';

const rows = (text: string, open: string[] = [''], comments = false) => {
  const read = readJson(text, { comments });
  if (!read.ok) throw new Error(read.message);
  return jsonRows(read, new Set(open)).map(({ depth, name, text: said, isOpen }) => `${'  '.repeat(depth)}${isOpen === null ? '' : isOpen ? 'v ' : '> '}${name === null ? '' : `${name}: `}${said}`);
};

describe('a JSON file as a tree', () => {
  it('keeps the order, the keys written twice and the numbers as they are written', () => {
    expect(rows('{"b": 12345678901234567890, "a": [1.10, "x", null, true], "b": {}}')).toEqual(['v 3 keys', '  b: 12345678901234567890', '  > a: 4 items', '  b: 0 keys']);
    expect(rows('{"a": [1.10, "x", null, true]}', ['', '/0'])).toEqual(['v 1 key', '  v a: 4 items', '    0: 1.10', '    1: x', '    2: null', '    3: true']);
    expect(rows('{"a": 1}', [])).toEqual(['> 1 key']);
    expect(rows('7')).toEqual(['7']);
  });

  it('takes comments and a comma at the end in .jsonc alone', () => {
    const text = '{\n  // why\n  "a": 1,\n}';
    expect(rows(text, [''], true)).toEqual(['v 1 key', '  a: 1']);
    expect(readJson(text)).toMatchObject({ ok: false, line: 2 });
  });

  it('says where it breaks', () => {
    expect(readJson('{\n  "a": 1\n  "b": 2\n}')).toEqual({ ok: false, message: 'Comma expected', line: 3 });
    expect(readJson(' \n')).toEqual({ ok: false, message: 'The file is empty', line: 1 });
    expect(readJson('['.repeat(600) + ']'.repeat(600))).toMatchObject({ ok: false });
    expect(readJson('\uFEFF{}')).toMatchObject({ ok: true });
  });
});

describe('an HTML file as a page', () => {
  it('has its limits before anything of its own, and its document type once', () => {
    const page = isolatedPage('\uFEFF<!doctype html>\n<html><head><script>x()</script></head></html>');
    expect(page.match(/<!doctype/gi)).toHaveLength(1);
    expect(page.indexOf('Content-Security-Policy')).toBeLessThan(page.indexOf('<script>'));
    expect(page).toContain("connect-src 'none'");
    expect(page).not.toContain('http:');
  });
});
