// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The JSON reader (json-reader.ts) and its tree (JsonReaderTree.tsx): what is read from a text, the errors with
// their place, and the tree a container shows, opened a level at a time.
import { cleanup, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ParseError, ParseErrorCode, ParseOptions } from 'jsonc-parser';

const forced = vi.hoisted(() => ({ error: null as object | null, noTree: false, tree: null as object | null }));

// The parser, with three answers a real text cannot give: an error code the reader has no words for, no tree
// without an error, and a container without its children.
vi.mock('jsonc-parser', async (importOriginal) => {
  const real = await importOriginal<typeof import('jsonc-parser')>();
  return {
    ...real,
    parseTree: (text: string, errors: ParseError[], options: ParseOptions) => {
      if (forced.error) {
        errors.push(unchecked<ParseError>(forced.error));
        return undefined;
      }
      if (forced.tree) return forced.tree;
      return forced.noTree ? undefined : real.parseTree(text, errors, options);
    },
    printParseErrorCode: (code: ParseErrorCode) => ((code as number) === 999 ? 'SomethingNew' : real.printParseErrorCode(code)),
  };
});

import { JsonReader, lineColumn, parseJsonForReader, renderTree } from './json-reader';
import type { JsonReaderNode, JsonReaderState } from './json-reader';
import { nth } from '../../../../testing/test-dom';
import { createPreviewFind } from '../../editor/find';
import { areaOf, count, type } from '../../../../testing/editor/find-kit';
import { unchecked } from '../../../../testing/stand-in';

afterEach(() => {
  cleanup();
  forced.error = null;
  forced.noTree = false;
  forced.tree = null;
});

describe('parseJsonForReader', () => {
  test('reads every kind of value, keeping the number as written and the order and duplicates of the keys', () => {
    const result = parseJsonForReader('{"b": 1.50, "a": [true, null, "x"], "b": {}, "c": []}');
    expect(result).toEqual({
      ok: true,
      root: {
        type: 'object',
        entries: [
          { key: 'b', value: { type: 'number', text: '1.50' } },
          { key: 'a', value: { type: 'array', items: [{ type: 'boolean', value: true }, { type: 'null' }, { type: 'string', value: 'x' }] } },
          { key: 'b', value: { type: 'object', entries: [] } },
          { key: 'c', value: { type: 'array', items: [] } },
        ],
      },
    });
  });

  test('reads past a byte order mark and keeps positions as the editor shows them', () => {
    expect(parseJsonForReader('﻿[1]')).toEqual({ ok: true, root: { type: 'array', items: [{ type: 'number', text: '1' }] } });
    expect(parseJsonForReader('﻿[1,]')).toMatchObject({ ok: false, offset: 4, line: 1, column: 5 });
  });

  test('takes anything that is not text as text, and nothing as an error', () => {
    expect(parseJsonForReader(7)).toEqual({ ok: true, root: { type: 'number', text: '7' } });
    expect(parseJsonForReader(undefined)).toMatchObject({ ok: false, message: 'Expected a value', line: 1, column: 1 });
  });

  test('says in words what is wrong and where', () => {
    expect(parseJsonForReader('{\n  "a": }')).toEqual({ ok: false, message: 'Expected a value', offset: 9, line: 2, column: 8 });
    expect(parseJsonForReader('[1 2]')).toMatchObject({ ok: false, message: "Expected ','" });
    expect(parseJsonForReader('{"a" 1}')).toMatchObject({ ok: false, message: "Expected ':' after the property name" });
    expect(parseJsonForReader('{1: 2}')).toMatchObject({ ok: false, message: 'Expected a property name in double quotes' });
    expect(parseJsonForReader('{a: 1}')).toMatchObject({ ok: false, message: 'Unexpected character' });
  });

  test.each([
    ['"abc', 'Unterminated string'],
    ['[1e]', 'Invalid number'],
    ['"\\u12"', 'Invalid \\u escape'],
    ['"\\q"', 'Invalid escape'],
    ['"a\tb"', 'Unescaped control character in a string'],
    ['{"a":1}}', 'Unexpected content after the end of the JSON value'],
    ['[', "Expected ']'"],
    ['{', "Expected '}'"],
    ['/* x', 'Comments are not allowed in .json (they are in .jsonc)'],
  ])('%j reads as "%s"', (text, message) => {
    expect(parseJsonForReader(text)).toMatchObject({ ok: false, message });
  });

  test('an unterminated comment and a bad number are said as such in .jsonc', () => {
    expect(parseJsonForReader('/* x', { comments: true })).toMatchObject({ ok: false, message: 'Unterminated comment' });
    expect(parseJsonForReader('[1e]', { comments: true })).toMatchObject({ ok: false, message: 'Invalid number' });
  });

  test('.json is strict and .jsonc allows comments and a trailing comma', () => {
    expect(parseJsonForReader('// note\n{"a": 1}')).toMatchObject({ ok: false, message: 'Comments are not allowed in .json (they are in .jsonc)' });
    expect(parseJsonForReader('[1,]')).toMatchObject({ ok: false });
    expect(parseJsonForReader('// note\n{"a": 1,}', { comments: true })).toMatchObject({ ok: true });
  });

  test('refuses a text nested too deep, at the level where it passes the limit', () => {
    const text = `${'['.repeat(513)}${']'.repeat(513)}`;
    expect(parseJsonForReader(text)).toEqual({
      ok: false,
      message: 'Nested more than 512 levels, too deep to show',
      offset: 512,
      line: 1,
      column: 513,
    });
    const allowed = `${'['.repeat(512)}${']'.repeat(512)}`;
    expect(parseJsonForReader(allowed)).toMatchObject({ ok: true });
  });

  test('names an error it has no words for by its code, and answers a missing tree', () => {
    forced.error = { error: 999, offset: 2, length: 1 };
    expect(parseJsonForReader('{"a"}')).toMatchObject({ ok: false, message: 'SomethingNew', offset: 2 });
    forced.error = null;
    forced.noTree = true;
    expect(parseJsonForReader('1')).toEqual({ ok: false, message: 'Expected a value', offset: 0, line: 1, column: 1 });
  });
});

describe('a container node without children', () => {
  test('reads as an empty object or array', () => {
    forced.tree = { type: 'object', offset: 0, length: 2 };
    expect(parseJsonForReader('{}')).toEqual({ ok: true, root: { type: 'object', entries: [] } });
    forced.tree = { type: 'array', offset: 0, length: 2 };
    expect(parseJsonForReader('[]')).toEqual({ ok: true, root: { type: 'array', items: [] } });
  });
});

describe('lineColumn', () => {
  test('counts lines and columns from one, and stops at the end of the text', () => {
    expect(lineColumn('ab\ncd\nef', 0)).toEqual({ line: 1, column: 1 });
    expect(lineColumn('ab\ncd\nef', 4)).toEqual({ line: 2, column: 2 });
    expect(lineColumn('ab\ncd\nef', 7)).toEqual({ line: 3, column: 2 });
    expect(lineColumn('ab', 50)).toEqual({ line: 1, column: 51 });
    expect(JsonReader).toEqual({ parseJsonForReader, renderTree, lineColumn });
  });
});

function parsed(text: string): JsonReaderNode {
  const result = parseJsonForReader(text);
  if (!result.ok) throw new Error(result.message);
  return result.root;
}

const rows = (container: HTMLElement): string[] => [...container.querySelectorAll('.json-reader-row')].map((row) => row.textContent);

describe('renderTree', () => {
  test('draws scalars and empty containers as leaves, with the quoted key or the index before them', () => {
    const container = document.createElement('div');
    const state: JsonReaderState = { open: null };
    renderTree(container, parsed('{"s": "text", "n": -0.5e3, "t": false, "z": null, "o": {}, "a": []}'), state);
    expect(rows(container)).toEqual(['{…}6 keys', '"s": "text"', '"n": -0.5e3', '"t": false', '"z": null', '"o": {}', '"a": []']);
    expect(container.querySelector('.json-reader-string')?.textContent).toBe('"text"');
    expect(container.querySelector('.json-reader-boolean')?.textContent).toBe('false');
    expect(state.open).toEqual(new Set(['']));
  });

  test('opens the top level and its containers while there are few, and counts the keys and items', () => {
    const container = document.createElement('div');
    const state: JsonReaderState = { open: null };
    renderTree(container, parsed('{"one": {"k": 1}, "list": [1, 2]}'), state);
    const nodes = [...container.querySelectorAll('details')];
    expect(nodes.map((node) => node.open)).toEqual([true, true, true]);
    expect(rows(container)[1]).toBe('"one": {…}1 key');
    expect(rows(container)[3]).toBe('"list": […]2 items');
    expect(container.querySelector('.json-reader-index')?.textContent).toBe('0');
    expect(state.open).toEqual(new Set(['', '/one', '/list']));
  });

  test('keeps the containers of a wide top level closed, and builds one the first time it opens', () => {
    const container = document.createElement('div');
    const state: JsonReaderState = { open: null };
    const wide = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`k${i}`, { inner: i }]));
    renderTree(container, parsed(JSON.stringify(wide)), state);
    const first = nth(container.querySelectorAll('details'), 1);
    expect(first.open).toBe(false);
    expect(first.querySelector('.json-reader-children')?.children).toHaveLength(0);
    first.open = true;
    fireEvent(first, new Event('toggle'));
    expect(state.open?.has('/k0')).toBe(true);
    expect(first.querySelector('.json-reader-children')?.children).toHaveLength(1);
    first.open = false;
    fireEvent(first, new Event('toggle'));
    expect(state.open?.has('/k0')).toBe(false);
    expect(first.querySelector('.json-reader-children')?.children).toHaveLength(1);
  });

  test('marks a duplicate key, and tells apart the paths of two keys of one name', () => {
    const container = document.createElement('div');
    const state: JsonReaderState = { open: null };
    renderTree(container, parsed('{"a": {"x": 1}, "a": {"y": 2}, "b": {"z": 3}}'), state);
    const keys = [...container.querySelectorAll('.json-reader-key')];
    expect(keys.filter((key) => key.classList.contains('json-reader-dup')).map((key) => key.textContent)).toEqual(['"a"', '"a"']);
    expect(nth(keys, 0).getAttribute('title')).toBe('Duplicate key. Most JSON readers keep only the last one.');
    expect(keys.find((key) => key.textContent === '"b"')?.getAttribute('title')).toBeNull();
    expect(state.open).toEqual(new Set(['', '/a', '/a#1', '/b']));
  });

  test('a later render opens what the user left open, and a container emptied by hand gets a new root', () => {
    const container = document.createElement('div');
    const state: JsonReaderState = { open: null };
    const tree = parsed('{"a": {"x": 1}, "b": {"y": 2}}');
    renderTree(container, tree, state);
    const second = nth(container.querySelectorAll('details'), 2);
    second.open = false;
    fireEvent(second, new Event('toggle'));
    renderTree(container, tree, state);
    expect([...container.querySelectorAll('details')].map((node) => node.open)).toEqual([true, true, false]);
    // React then finds its own nodes gone when the old root unmounts: it says so, and the new root draws.
    const reported: string[] = [];
    const swallow = (event: ErrorEvent): void => {
      event.preventDefault();
      reported.push(event.message);
    };
    window.addEventListener('error', swallow);
    container.replaceChildren();
    renderTree(container, tree, state);
    window.removeEventListener('error', swallow);
    expect(reported.every((message) => message.includes('not a child'))).toBe(true);
    expect(container.querySelectorAll('details')).toHaveLength(3);
    expect([...container.querySelectorAll('details')].map((node) => node.open)).toEqual([true, true, false]);
  });

  test('a single key or item is said in the singular', () => {
    const container = document.createElement('div');
    renderTree(container, parsed('[[7]]'), { open: null });
    expect(rows(container)[0]).toBe('[…]1 item');
    expect(rows(container)[1]).toBe('0: […]1 item');
  });
});

describe('a container with many children', () => {
  const more = (container: HTMLElement): HTMLButtonElement | null => container.querySelector<HTMLButtonElement>('.json-reader-more button');
  const leaves = (container: HTMLElement): number => container.querySelectorAll('.json-reader-leaf:not(.json-reader-more)').length;

  test('draws a page of them, and a row that adds the next page until none is left', () => {
    const container = document.createElement('div');
    const state: JsonReaderState = { open: null };
    renderTree(container, parsed(JSON.stringify(Array.from({ length: 501 }, (_, i) => i))), state);
    expect(leaves(container)).toBe(500);
    expect(more(container)?.textContent).toBe('Show 1 more (1 left)');
    fireEvent.click(unchecked<HTMLButtonElement>(more(container)));
    expect(leaves(container)).toBe(501);
    expect(more(container)).toBeNull();
  });

  test('the row says how many are left and how many it adds, a page at a time', () => {
    const container = document.createElement('div');
    renderTree(container, parsed(JSON.stringify(Array.from({ length: 1100 }, (_, i) => i))), { open: null });
    expect(more(container)?.textContent).toBe('Show 500 more (600 left)');
    fireEvent.click(unchecked<HTMLButtonElement>(more(container)));
    expect([leaves(container), more(container)?.textContent]).toEqual([1000, 'Show 100 more (100 left)']);
  });

  test('keeps what was shown when the tree is drawn again, and draws a small one whole', () => {
    const container = document.createElement('div');
    const state: JsonReaderState = { open: null };
    const text = JSON.stringify(Array.from({ length: 510 }, (_, i) => i));
    renderTree(container, parsed(text), state);
    fireEvent.click(unchecked<HTMLButtonElement>(more(container)));
    renderTree(container, parsed(text), state);
    expect([leaves(container), more(container)]).toEqual([510, null]);
    const small = document.createElement('div');
    renderTree(small, parsed('[1, 2]'), { open: null });
    expect([leaves(small), more(small)]).toEqual([2, null]);
  });

  test('find in the reader says that it searches the items shown, until a page more is drawn', () => {
    const host = document.createElement('div');
    const container = document.createElement('div');
    host.append(container);
    document.body.append(host);
    container.scrollBy = unchecked<never>(vi.fn());
    renderTree(container, parsed(JSON.stringify(Array.from({ length: 501 }, (_, i) => `item-${i}`))), { open: null });
    const preview = createPreviewFind(host, container);
    preview.open({ seed: false, reveal: false });
    // The last item is not drawn: find cannot reach it, and does not pretend to have looked.
    type(areaOf(host, '.cm-find-input'), 'item-500');
    expect(count(host)).toBe('No results in the items shown');
    fireEvent.click(unchecked<HTMLButtonElement>(more(container)));
    preview.refresh();
    expect(count(host)).toBe('1 found');
    host.remove();
  });

  test('does the same with the keys of an object, and a key of one name twice is marked before the second is shown', () => {
    const container = document.createElement('div');
    const entries = Array.from({ length: 520 }, (_, i) => `"k${i}": ${i}`);
    renderTree(container, parsed(`{"dup": 0, ${entries.join(', ')}, "dup": 1}`), { open: null });
    expect(leaves(container)).toBe(500);
    const dups = (): number => container.querySelectorAll('.json-reader-dup').length;
    expect(dups()).toBe(1);
    fireEvent.click(unchecked<HTMLButtonElement>(more(container)));
    expect([leaves(container), dups(), more(container)]).toEqual([522, 2, null]);
  });
});
