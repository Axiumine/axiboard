/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';

import { fileSymbols } from '../editor-page/symbols';

const symbols = (doc, filename, language) => fileSymbols(EditorState.create({ doc, extensions: language ? [language] : [] }), filename).map((s) => `${'.'.repeat(s.depth)}${s.kind} ${s.name}:${s.line}`);

describe('Go to symbol in the editor page', () => {
  it('lists the classes, methods, functions and types of the code, with what holds them', () => {
    const code = 'interface Line { total: number }\nclass Cart {\n  add() {}\n}\nexport const cartTotal = (lines: Line[]) => 0;\nfunction toCents() {}\n';
    expect(symbols(code, 'cart.ts', javascript({ typescript: true }))).toEqual(['interface Line:0', 'class Cart:1', '.method add:2', 'function cartTotal:4', 'function toCents:5']);
  });

  it('lists the headings of Markdown, the top keys of JSON and the functions of a shell script', () => {
    expect(symbols('# Fernwood\n\n## Cart ##\n', 'README.md', markdown())).toEqual(['heading Fernwood:0', '.heading Cart:2']);
    expect(symbols('{\n "name": "a",\n "scripts": { "test": "b" }\n}', 'package.json', json())).toEqual(['key name:1', 'key scripts:2']);
    expect(symbols('set -e\nbuild() {\n}\nfunction ship {\n}\n', 'ship.sh')).toEqual(['function build:1', 'function ship:3']);
    expect(symbols('plain', 'a.txt')).toEqual([]);
  });
});
