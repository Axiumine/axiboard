// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the editor asks the code graph besides a definition (lsp/graph-navigation.ts), and its handlers
// (ipc/editor-navigation.ts): usages, implementations, what a symbol implements, and the counts of a file.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const srcPaths = require('../testing/paths');
const { findUsagesInGraph, findRelativesInGraph, countUsagesInGraph } = require(srcPaths.file('src/main/lsp/graph-navigation'));
const { findDefinitionInGraph } = require(srcPaths.file('src/main/lsp/graph-definition'));
const { readSourceText, registerNavigation } = require(srcPaths.file('src/main/ipc/editor-navigation'));
const { indexOfWord } = require(srcPaths.file('src/common/whole-word'));

const ROOT = path.resolve('/repo');
const at = (rel) => path.join(ROOT, rel);
/** An end of an edge as the query returns it. */
const end = (name, label, file, ...lines) => [name, label, file, lines[0], lines[1] ?? lines[0]];

/** The graph's answer and the files' texts; `asked` keeps the queries. */
function world(rows, files = {}, extra = {}) {
  const asked = [];
  return {
    asked,
    deps: {
      folderOf: () => ({ projectId: 'p', folder: ROOT }),
      query: async (projectId, folder, tool, args) => {
        asked.push([projectId, folder, tool, args]);
        return { columns: [], rows, ...extra };
      },
      readText: async (file) => files[path.relative(ROOT, file).split(path.sep).join('/')] ?? null,
    },
  };
}
const lines = (found) => found.locations.map((l) => `${path.relative(ROOT, l.file).split(path.sep).join('/')}:${l.line}:${l.column}`);

test('a name is found as a whole word only', () => {
  assert.equal(indexOfWord('addAll(add)', 'add'), 7);
  assert.equal(indexOfWord('addAll $add', 'add'), -1);
  assert.equal(indexOfWord('', 'add'), -1);
});

const ADD = end('add', 'Function', 'src/util.ts', 1, 3);
const UTIL = 'export function add(a, b) {\n  return a + b;\n}\nadd(1, 2);\n';
const MAIN = 'import { add } from "./util";\nfunction run() {\n  add(1, 2);\n  return add(3, 4);\n}\n';

test('the usages of a declaration are the lines that name it in the symbols that use it, the file asked from first', async () => {
  const { deps, asked } = world(
    [
      [...end('run', 'Function', 'src/main.ts', 2, 5), ...ADD, 3],
      [...end('src/main.ts', 'Module', 'src/main.ts', 1, 6), ...ADD, null],
      [...end('src/util.ts', 'Module', 'src/util.ts', 1, 5), ...ADD, 4],
      [...end('late', 'Function', 'src/a.ts', 9, 9), ...ADD, 9],
    ],
    { 'src/util.ts': UTIL, 'src/main.ts': MAIN },
  );
  const found = await findUsagesInGraph(deps, at('src/util.ts'), { word: 'add', line: 1 });
  // The declaration itself (util.ts:1) is not a usage; a file that cannot be read keeps the graph's line.
  assert.deepEqual(lines(found), ['src/util.ts:4:1', 'src/a.ts:9:1', 'src/main.ts:1:10', 'src/main.ts:3:3', 'src/main.ts:4:10']);
  assert.deepEqual(found.locations.at(3), { file: at('src/main.ts'), line: 3, column: 3, name: 'run', label: 'Function', text: 'add(1, 2);' });
  assert.equal(found.locations.at(0).name, '', 'a line of the module names no symbol');
  assert.equal(found.more, false);
  assert.equal(asked[0][2], 'query_graph');
  assert.match(asked[0][3].query, /CALLS\|USAGE\|CALL_REFERENCE.*WHERE b\.name = 'add'/);
});

test('a usage that names it otherwise (a renamed import) is at the graph line, else where its symbol starts, else the first', async () => {
  const { deps } = world(
    [
      [...end('one', 'Function', 'src/one.ts', 2, 3), ...ADD, 3],
      [...end('two', 'Function', 'src/two.ts', 2, 99), ...ADD, null],
      [...end('three', 'Function', 'src/three.ts', 0, 0), ...ADD, null],
    ],
    { 'src/one.ts': 'a\nb\n  plus()\n', 'src/two.ts': 'a\nb\n', 'src/three.ts': '' },
  );
  assert.deepEqual(lines(await findUsagesInGraph(deps, at('src/util.ts'), { word: 'add', line: 1 })), ['src/one.ts:3:1', 'src/three.ts:1:1', 'src/two.ts:2:1']);
});

test('of several symbols with the name: the one declared at the cursor, used around it, used in the file, else all', async () => {
  const other = end('add', 'Method', 'lib/other.ts', 7, 8);
  const { deps } = world([
    [...end('run', 'Function', 'src/main.ts', 2, 5), ...ADD, 3],
    [...end('more', 'Function', 'src/main.ts', 7, 9), ...other, 8],
    [...end('far', 'Function', 'lib/far.ts', 1, 1), ...other, 1],
  ]);
  const ask = async (file, line) => lines(await findUsagesInGraph(deps, at(file), { word: 'add', line })).join(' ');
  assert.equal(await ask('lib/other.ts', 7), 'lib/far.ts:1:1 src/main.ts:8:1');
  assert.equal(await ask('src/main.ts', 4), 'src/main.ts:3:1');
  assert.equal(await ask('src/main.ts', 20), 'src/main.ts:3:1 src/main.ts:8:1 lib/far.ts:1:1');
  assert.equal(await ask('src/none.ts', 1), 'lib/far.ts:1:1 src/main.ts:3:1 src/main.ts:8:1');
});

test('a path that leaves the folder and an edge without a file are left out; more edges than asked for are told', async () => {
  const { deps } = world(
    [
      [...end('out', 'Function', '../secret.ts', 1, 1), ...ADD, 1],
      [...end('env', 'EnvVar', null, null, null), ...ADD, null],
      [...end('in', 'Function', 'src/in.ts', 4, 4), ...ADD, 4],
    ],
    {},
    { has_more: true },
  );
  const found = await findUsagesInGraph(deps, at('src/util.ts'), { word: 'add', line: 1 });
  assert.deepEqual([lines(found), found.more], [['src/in.ts:4:1'], true]);
});

test('no more than 200 files are read, and the answer says there are others', async () => {
  const { deps } = world(Array.from({ length: 201 }, (_, i) => [...end('f', 'Function', `src/f${i}.ts`, 1, 1), ...ADD, 1]));
  const found = await findUsagesInGraph(deps, at('src/util.ts'), { word: 'add', line: 1 });
  assert.deepEqual([found.locations.length, found.more], [200, true]);
});

test('what cannot be asked or found says why', async () => {
  const { deps } = world([]);
  const usages = (over, word = 'add') => findUsagesInGraph({ ...deps, ...over }, at('src/a.ts'), { word, line: 1 });
  assert.deepEqual(await usages({}), { error: 'not-found', message: 'No usages of add in the code graph' });
  assert.equal((await usages({}, "a' OR 1")).error, 'no-symbol');
  assert.equal((await usages({ folderOf: () => null })).error, 'outside-project');
  assert.deepEqual(
    await usages({
      query: async () => {
        throw Object.assign(new Error('Index it first'), { code: 'not-indexed' });
      },
    }),
    { error: 'not-indexed', message: 'Index it first' },
  );
  assert.deepEqual(
    await usages({
      query: async () => {
        throw new Error('down');
      },
    }),
    { error: 'error', message: 'down' },
  );
  assert.equal((await findRelativesInGraph(deps, at('src/a.ts'), { word: 'add', line: 1 }, 'implementations')).message, 'No implementation of add in the code graph');
  assert.equal((await findRelativesInGraph(deps, at('src/a.ts'), { word: 'add', line: 1 }, 'supers')).message, 'add implements nothing in the code graph');
});

test('implementations are the symbols that extend it, and supers the ones it extends, each once', async () => {
  const shape = end('Shape', 'Interface', 'src/shape.ts', 3, 5);
  const rows = [
    [...end('Square', 'Class', 'src/z.ts', 9, 20), ...shape, null],
    [...end('Circle', 'Class', 'src/a.ts', 8, 9), ...shape, null],
    [...end('Dot', 'Class', 'src/a.ts', 0, 0), ...shape, null],
    [...end('Circle', 'Class', 'src/a.ts', 8, 9), ...shape, null],
    [...end('Out', 'Class', '../out.ts', 1, 1), ...shape, null],
  ];
  const down = world(rows);
  assert.deepEqual(lines(await findRelativesInGraph(down.deps, at('src/shape.ts'), { word: 'Shape', line: 3 }, 'implementations')), ['src/a.ts:1:1', 'src/a.ts:8:1', 'src/z.ts:9:1']);
  assert.match(down.asked[0][3].query, /INHERITS\|IMPLEMENTS\|OVERRIDE.*WHERE b\.name = 'Shape'/);
  const up = world([rows[1]]);
  assert.deepEqual(lines(await findRelativesInGraph(up.deps, at('src/a.ts'), { word: 'Circle', line: 8 }, 'supers')), ['src/shape.ts:3:1']);
  assert.match(up.asked[0][3].query, /WHERE a\.name = 'Circle'/);
  // On the name, with its line, where the file still has it there.
  const read = world(rows.slice(0, 2), { 'src/a.ts': `${'\n'.repeat(7)}  class Circle implements Shape {`, 'src/z.ts': 'moved' });
  const found = await findRelativesInGraph(read.deps, at('src/shape.ts'), { word: 'Shape', line: 3 }, 'implementations');
  assert.deepEqual(lines(found), ['src/a.ts:8:9', 'src/z.ts:9:1']);
  assert.deepEqual(
    found.locations.map((l) => l.text),
    ['class Circle implements Shape {', ''],
  );
});

test('the counts of a file add up the kinds of use, by symbol and line, for functions, classes and types only', async () => {
  const { deps, asked } = world([
    ['run', 'Function', 9, 'CALLS', 2],
    ['run', 'Function', 9, 'USAGE', 3],
    ['Shape', 'Interface', 3, 'IMPLEMENTS', 4],
    ['Shape', 'Interface', 3, 'USAGE', '1'],
    ['x', 'Variable', 1, 'USAGE', 8],
    ['lost', 'Function', null, 'CALLS', 1],
  ]);
  assert.deepEqual(await countUsagesInGraph(deps, at('src/main.ts')), {
    symbols: [
      { name: 'Shape', line: 3, users: 1, implementers: 4 },
      { name: 'run', line: 9, users: 5, implementers: 0 },
    ],
  });
  assert.match(asked[0][3].query, /WHERE b\.file_path = 'src\/main\.ts'/);
  assert.equal((await countUsagesInGraph(deps, at("src/it's.ts"))).error, 'unsupported');
  assert.equal((await countUsagesInGraph({ ...deps, folderOf: () => null }, at('a.ts'))).error, 'outside-project');
  assert.equal(
    (
      await countUsagesInGraph(
        {
          ...deps,
          query: async () => {
            throw new Error('down');
          },
        },
        at('a.ts'),
      )
    ).message,
    'down',
  );
});

test('a folder at the root of the disk holds its files too', async () => {
  const { deps } = world([[...end('run', 'Function', 'main.ts', 2, 2), ...ADD, 2]]);
  const found = await findUsagesInGraph({ ...deps, folderOf: () => ({ projectId: 'p', folder: path.parse(ROOT).root }) }, at('x.ts'), { word: 'add', line: 1 });
  assert.equal(found.locations.length, 1);
});

test('a definition is at its name when its file can be read', async () => {
  const query = async () => ({
    cols: ['name', 'label', 'file_path', 'start_line', 'qualified_name'],
    rows: [
      ['add', 'Function', 'src/util.ts', 1, 'q.add'],
      ['add', 'Function', 'src/gone.ts', 4, 'g.add'],
    ],
  });
  const { deps } = world([], { 'src/util.ts': UTIL });
  const found = await findDefinitionInGraph({ ...deps, query }, at('src/util.ts'), 'add');
  assert.deepEqual(
    found.locations.map((l) => [l.line, l.column]),
    [
      [1, 17],
      [4, undefined],
    ],
  );
});

test('a source file is read as text; one that is gone or larger than 2 MB is not', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axb-nav-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'a.ts'), 'add()');
  fs.writeFileSync(path.join(dir, 'big.ts'), Buffer.alloc(2 * 1024 * 1024 + 1, 97));
  assert.equal(await readSourceText(path.join(dir, 'a.ts')), 'add()');
  assert.equal(await readSourceText(path.join(dir, 'big.ts')), null);
  assert.equal(await readSourceText(path.join(dir, 'gone.ts')), null);
});

test('the handlers ask the graph of the file own project, whatever a page sends', async () => {
  const handlers = new Map();
  const asked = [];
  registerNavigation(
    { handle: (name, fn) => handlers.set(name, fn) },
    (fn) =>
      (_event, ...args) =>
        fn(...args),
    () => ({
      lspProjects: { folderOf: () => ({ projectId: 'p', folder: ROOT }) },
      knowledge: {
        query: (...args) => {
          asked.push(args);
          return { rows: [] };
        },
      },
      findDefinitionInGraph: () => 'definition',
    }),
  );
  const invoke = (name, ...args) => handlers.get(name)({}, ...args);
  assert.equal((await invoke('editor-find-usages', at('a.ts'), { word: 'add', line: 2 })).error, 'not-found');
  assert.equal((await invoke('editor-find-usages', at('a.ts'), null)).error, 'no-symbol');
  assert.match((await invoke('editor-find-relatives', at('a.ts'), { word: 'add' }, 'supers')).message, /implements nothing/);
  assert.match((await invoke('editor-find-relatives', at('a.ts'), { word: 'add' }, 'other')).message, /No implementation/);
  assert.deepEqual(await invoke('editor-usage-counts', at('a.ts')), { symbols: [] });
  assert.deepEqual(
    asked.map((a) => a.slice(0, 3)),
    Array.from({ length: 4 }, () => ['p', ROOT, 'query_graph']),
  );
});
