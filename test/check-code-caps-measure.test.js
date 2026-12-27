// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/check-code-caps.ts: what it measures in one file's source text.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScript } = require('../testing/gate-fixtures');

const load = () => loadScript('check-code-caps.ts');

/** `count` one-line statements. */
const statements = (count) => Array.from({ length: count }, (_, index) => `  void ${String(index)};`).join('\n');

/** `count` one-line class members. */
const members = (count) => Array.from({ length: count }, (_, index) => `  p${String(index)} = ${String(index)};`).join('\n');

/** A class of exactly `lines` lines, `head` before it. */
const classOf = (head, lines) => `${head}\n${members(lines - 2)}\n}\n`;

/** `open`, `count` statements and `close`: exactly `lines` lines long (`lines` >= 2). */
const block = (open, close, lines) => `${open}\n${statements(lines - 2)}\n${close}\n`;

/** The violations of `text` as `[line, kind, name, value]`. */
async function measured(text, path = 'src/a.ts') {
  const { measureSource } = await load();
  return measureSource(text, path).map((item) => [item.line, item.kind, item.name, item.value]);
}

test('CAPS are the caps of the docs', async () => {
  const { CAPS } = await load();
  assert.deepEqual(CAPS, { file: 500, function: 50, class: 300, params: 4, nesting: 4 });
});

test('countLines counts lines as Python splitlines() does', async () => {
  const { countLines } = await load();
  assert.equal(countLines(''), 0);
  assert.equal(countLines('a'), 1);
  assert.equal(countLines('a\n'), 1);
  assert.equal(countLines('a\r'), 1);
  assert.equal(countLines('a\r\n'), 1);
  assert.equal(countLines('a\nb'), 2);
  assert.equal(countLines('a\r\nb\rc'), 3);
  assert.equal(countLines('a\n\n'), 2);
  assert.equal(countLines('\n'), 1);
});

test('a file is over its cap only above 500 lines', async () => {
  assert.deepEqual(await measured(`${'// c\n'.repeat(500)}`), []);
  assert.deepEqual(await measured(`${'// c\n'.repeat(501)}`), [[1, 'file', '-', 501]]);
  assert.deepEqual(await measured('// c\n'.repeat(500) + '// last, with no line break'), [[1, 'file', '-', 501]]);
});

test('test code counts towards the file cap only', async () => {
  const long = `${block('function tooLong() {', '}', 60)}${'// c\n'.repeat(500)}`;
  for (const path of ['test/a.test.js', 'testing/helper.js', 'e2e/flow.ts', 'src/renderer/View.test.tsx', 'src/x.test.mts']) {
    const found = await measured(long, path);
    assert.deepEqual(
      found.map(([, kind]) => kind),
      ['file'],
      path,
    );
  }
  assert.deepEqual(
    (await measured(long, 'src/not-a-test.ts')).map(([, kind]) => kind),
    ['file', 'function'],
  );
  assert.deepEqual(await measured(block('function tooLong() {', '}', 60), 'test/x.js'), []);
});

test('a function is over its cap only above 50 lines, and is named', async () => {
  assert.deepEqual(await measured(block('function ok() {', '}', 50)), []);
  assert.deepEqual(await measured(block('function declared() {', '}', 51)), [[1, 'function', 'declared', 51]]);
});

test('a decorator belongs to the function and to the class it decorates', async () => {
  const method = `class K {\n  @dec\n  m() {\n${statements(48)}\n  }\n}\n`;
  assert.deepEqual(await measured(method), [[2, 'function', 'K.m', 51]]);
  // the decorator line comes on top of the `lines` of classOf
  assert.deepEqual(await measured(classOf('@dec\nclass Big {', 300)), [[1, 'class', 'Big', 301]]);
  assert.deepEqual(await measured(classOf('@dec\nclass Big {', 299)), []);
});

test('a function is named by its own name, by what it is assigned to, or by the call it is handed to', async () => {
  const cases = [
    ['const arrow = () => {', '};', 'arrow'],
    ['const expr = function () {', '};', 'expr'],
    ['const named = function inner() {', '};', 'inner'],
    ['const obj = { prop: () => {', '} };', 'prop'],
    ['const obj = { method() {', '} };', 'method'],
    ['class K { field = () => {', '} }', 'K.field'],
    ['const { a } = () => {', '};', '{ a }'],
    ['foo(() => {', '});', 'foo()'],
    ['foo.bar . baz(function () {', '});', 'foo.bar.baz()'],
    ['new Thing(() => {', '});', 'Thing()'],
    ['(() => {', '})();', '<anonymous>'],
    ['[() => {', '}];', '<anonymous>'],
    ['export default function () {', '}', '<anonymous>'],
  ];
  for (const [open, close, name] of cases) {
    assert.deepEqual(await measured(block(open, close, 51)), [[1, 'function', name, 51]], open);
  }
  const long = `${'a'.repeat(70)}.call`;
  const [[, , name]] = await measured(block(`${long}(() => {`, '});', 51));
  assert.equal(name, `${long.slice(0, 60)}()`);
});

test('a class member is named by its class; a getter and a setter keep their names apart', async () => {
  const klass = (member) => `class K {\n${member}\n}\n`;
  const method = (head) => block(`  ${head} {`, '  }', 51);
  assert.deepEqual(await measured(klass(method('run()'))), [[2, 'function', 'K.run', 51]]);
  assert.deepEqual(await measured(klass(method('constructor()'))), [[2, 'function', 'K.constructor', 51]]);
  assert.deepEqual(await measured(klass(method('get value()'))), [[2, 'function', 'K.get value', 51]]);
  assert.deepEqual(await measured(klass(method('set value(v)'))), [[2, 'function', 'K.set value', 51]]);
  assert.deepEqual(await measured(klass(method('static make()'))), [[2, 'function', 'K.make', 51]]);
});

test('a function inside a function or a class expression is named by its path', async () => {
  const nested = `function outer() {\n${block('  function inner() {', '  }', 51)}}\n`;
  const found = await measured(nested);
  assert.deepEqual(found, [
    [1, 'function', 'outer', 53],
    [2, 'function', 'outer.inner', 51],
  ]);
  const expr = `const C = class {\n${block('  m() {', '  }', 51)}};\n`;
  assert.deepEqual(await measured(expr), [[2, 'function', 'C.m', 51]]);
  const anonymous = `export default class {\n${block('  m() {', '  }', 51)}}\n`;
  assert.deepEqual(await measured(anonymous), [[2, 'function', '<anonymous>.m', 51]]);
});

test('a declaration without a body is not a function', async () => {
  const bodiless = [
    'function f(a: string): void;',
    'function f(a: number): void;',
    block('function f(a: unknown) {', '}', 51).trimEnd(),
    'interface I {',
    '  m(a: number, b: number, c: number, d: number, e: number): void;',
    '}',
    'abstract class A {',
    '  abstract n(a: number, b: number, c: number, d: number, e: number): void;',
    '}',
    'declare function g(a: 1, b: 2, c: 3, d: 4, e: 5): void;',
    'type Fn = (a: 1, b: 2, c: 3, d: 4, e: 5) => void;',
  ].join('\n');
  assert.deepEqual(await measured(bodiless), [[3, 'function', 'f', 51]]);
});

test('a function with more than 4 parameters is over its cap; a `this` parameter is not counted', async () => {
  assert.deepEqual(await measured('function f(a, b, c, d) {}'), []);
  assert.deepEqual(await measured('function f(a: 1, b: 2, c: 3, d: 4, e: 5) {}'), [[1, 'params', 'f', 5]]);
  assert.deepEqual(await measured('function f(this: Window, a: 1, b: 2, c: 3, d: 4) {}'), []);
  assert.deepEqual(await measured('function f(this: Window, a: 1, b: 2, c: 3, d: 4, e: 5) {}'), [[1, 'params', 'f', 5]]);
  assert.deepEqual(await measured('function f({ a }, [b], ...rest) {}'), []);
  assert.deepEqual(await measured('const f = (a, b, c, d, e) => a;'), [[1, 'params', 'f', 5]]);
});

/** `depth` statements of `open`, nested in one another, around `inner`. */
const nest = (opens, inner) => `${opens.join('\n')}\n${inner}\n${'}\n'.repeat(opens.length)}`;
const fnWith = (code) => `function f() {\n${code}\n}\n`;
const stack = (line, count) => `${line}\n`.repeat(count);

test('nesting is over its cap above 4 levels of if, loop, switch and try', async () => {
  const ifs = (count) =>
    nest(
      Array.from({ length: count }, () => 'if (x) {'),
      'void 0;',
    );
  assert.deepEqual(await measured(fnWith(ifs(4))), []);
  assert.deepEqual(await measured(fnWith(ifs(5))), [[1, 'nesting', 'f', 5]]);
  assert.deepEqual(await measured(fnWith(ifs(7))), [[1, 'nesting', 'f', 7]]);
});

test('every kind of loop, a switch and a try open a level', async () => {
  const kinds = [
    ['for (;;) {', '}'],
    ['for (const k in o) {', '}'],
    ['for (const v of o) {', '}'],
    ['while (x) {', '}'],
    ['do {', '} while (x);'],
    ['switch (x) {\ncase 1:', '}'],
    ['try {', '} catch {}'],
  ];
  for (const [open, close] of kinds) {
    const around = (count) => fnWith(`${stack(open, count)}void 0;\n${stack(close, count)}`);
    assert.deepEqual(await measured(around(5)), [[1, 'nesting', 'f', 5]], open);
    assert.deepEqual(await measured(around(4)), [], open);
  }
  assert.deepEqual(await measured(fnWith('label: {\n{\nvoid 0;\n}\n}\n')), []);
});

test('an else if stays on the level of its if; an if inside an else block opens one', async () => {
  const chain = `if (a) {} ${'else if (b) {} '.repeat(8)}else {}`;
  assert.deepEqual(await measured(fnWith(chain)), []);
  const deep = nest(['if (a) {', 'if (b) {', 'if (c) {'], chain);
  assert.deepEqual(await measured(fnWith(deep)), []);
  const inElse = nest(['if (a) {', 'if (b) {', 'if (c) {'], 'if (d) {} else {\nif (e) {}\n}');
  assert.deepEqual(await measured(fnWith(inElse)), [[1, 'nesting', 'f', 5]]);
  const ofThen = 'if (a) if (b) if (c) if (d) if (e) void 0;';
  assert.deepEqual(await measured(fnWith(ofThen)), [[1, 'nesting', 'f', 5]]);
});

test('a nested function is measured on its own, and the outer one is not charged for it', async () => {
  const deep = nest(
    Array.from({ length: 5 }, () => 'if (x) {'),
    'void 0;',
  );
  const code = `function outer() {\nif (a) {\nconst inner = () => {\n${deep}\n};\n}\n}\n`;
  assert.deepEqual(await measured(code), [[3, 'nesting', 'outer.inner', 5]]);
  const methods = `class K {\n  m() {\n${deep}\n  }\n}\n`;
  assert.deepEqual(await measured(methods), [[2, 'nesting', 'K.m', 5]]);
});

test('code outside any function is not nested-measured, and a class resets the level', async () => {
  const top = nest(
    Array.from({ length: 6 }, () => 'if (x) {'),
    'void 0;',
  );
  assert.deepEqual(await measured(top), []);
  const inClass = `function f() {\nif (a) {\nclass K {\n  static { ${'if (x) { '.repeat(5)}${'} '.repeat(5)}}\n}\n}\n}\n`;
  assert.deepEqual(await measured(inClass), []);
});

test('a class is over its cap only above 300 lines', async () => {
  assert.deepEqual(await measured(classOf('class Big {', 300)), []);
  assert.deepEqual(await measured(classOf('class Big {', 301)), [[1, 'class', 'Big', 301]]);
  assert.deepEqual(await measured(classOf('const Big = class {', 301)), [[1, 'class', 'Big', 301]]);
  assert.deepEqual(await measured(classOf('export default class {', 301)), [[1, 'class', '<anonymous>', 301]]);
  assert.deepEqual(await measured(`namespace N {\n${classOf('  class Inner {', 301)}}\n`), [[2, 'class', 'Inner', 301]]);
});

test('a name that comes twice gets #2, #3 and so on, in the order of the source', async () => {
  const twice = `${block('function dup() {', '}', 51)}${block('function dup() {', '}', 52)}${block('function dup() {', '}', 53)}`;
  assert.deepEqual(await measured(twice), [
    [1, 'function', 'dup', 51],
    [52, 'function', 'dup#2', 52],
    [104, 'function', 'dup#3', 53],
  ]);
  const kinds = `function dup(a, b, c, d, e) {\n${statements(50)}\n}\n`;
  assert.deepEqual(await measured(kinds), [
    [1, 'function', 'dup', 52],
    [1, 'params', 'dup', 5],
  ]);
});

test('the file name says how the source is read: JSX in .tsx and .jsx, plain script in .js, .mjs and .cjs', async () => {
  const view = `const View = () => (\n  <div>\n${'text\n'.repeat(48)}  </div>\n);\n`;
  for (const path of ['src/View.tsx', 'src/View.jsx']) {
    assert.deepEqual(await measured(view, path), [[1, 'function', 'View', 52]], path);
  }
  const script = block('function f() {', '}', 51);
  for (const path of ['a.js', 'a.mjs', 'a.cjs', 'a.ts', 'a.mts', 'a.cts']) {
    assert.deepEqual(await measured(script, path), [[1, 'function', 'f', 51]], path);
  }
});
