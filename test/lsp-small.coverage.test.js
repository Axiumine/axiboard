// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the small lsp modules did not show yet: detectLanguages on a folder
// that is not there, the order of the definitions the graph finds and the
// lines it asks for, the login shell's PATH read once, and which files count
// as executable.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { detectLanguages, walkFiles, MAX_FILES } = require(srcPaths.file('lsp/detect'));
const { rankDefinitions, findDefinitionInGraph } = require(srcPaths.file('lsp/graph-definition'));
const { loginPath, findExecutable, locateServer, parseLoginPath, readLoginPath, searchDirs, MARK } = require(srcPaths.file('lsp/locate'));

/** A folder to work in, removed when `run` is done. */
async function inTempDir(run) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lsp-small-')));
  try {
    return await run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// --- detect ---

test('detectLanguages finds nothing in a folder that is not there, or a path that is a file', async () => {
  await inTempDir(async (dir) => {
    const file = path.join(dir, 'a.ts');
    fs.writeFileSync(file, '');
    assert.deepEqual(await detectLanguages(path.join(dir, 'missing')), {});
    assert.deepEqual(await detectLanguages(file), {});
  });
});

test('walkFiles goes down eight levels, and stops at the limit of files', async () => {
  await inTempDir(async (dir) => {
    let level = dir;
    for (let depth = 0; depth <= 10; depth++) {
      fs.writeFileSync(path.join(level, `at-${depth}.txt`), '');
      level = path.join(level, `d${depth}`);
      fs.mkdirSync(level);
    }
    assert.deepEqual(
      (await walkFiles(dir)).map((file) => path.basename(file)),
      Array.from({ length: 9 }, (_, depth) => `at-${depth}.txt`),
    );
  });
  const realRead = fs.readdirSync;
  const entry = (name, isDir) => ({ name, isDirectory: () => isDir, isFile: () => !isDir });
  fs.readdirSync = (dir) => {
    if (dir === '/big') return [entry('many', true), entry('later', true), entry('late.txt', false)];
    if (dir === path.join('/big', 'many')) return Array.from({ length: MAX_FILES + 5 }, (_, i) => entry(`f${i}.txt`, false));
    return [entry('never.txt', false)];
  };
  try {
    const files = await walkFiles('/big');
    assert.equal(files.length, MAX_FILES);
    assert.ok(!files.includes('late.txt') && !files.some((file) => file.includes('never')));
  } finally {
    fs.readdirSync = realRead;
  }
});

// --- graph-definition ---

const at = (name, label, file, start) => ({ qn: `q.${name}`, name, label, file, start, end: start });

test('the definitions in the folder of the file come before the others; among equals, functions before variables, then by path', () => {
  const items = [at('add', 'Variable', 'src/b.c', 3), at('add', 'Function', 'src/c.c', 9), at('add', 'Macro', 'src/a.c', 1), at('add', null, 'src/z.c', 0), at('add', 'Function', 'src/a2.c', 5), at('add', 'Function', 'lib/far.c', 8)];
  const ranked = rankDefinitions(items, { folder: '/repo', filePath: '/repo/src/main.c' });
  assert.deepEqual(
    ranked.map((r) => `${path.relative('/repo', r.file)}:${r.line}`),
    ['src/a2.c:5', 'src/c.c:9', 'src/b.c:3', 'src/a.c:1', 'src/z.c:1', 'lib/far.c:8'],
  );
  assert.deepEqual(ranked.at(0), { file: '/repo/src/a2.c', line: 5, name: 'add', label: 'Function', qn: 'q.add' });
});

test('a symbol with an absolute file is read relative to the folder, and one without a file or of a skipped kind is left out', () => {
  const items = [at('a', 'Function', '/repo/src/abs.c', 4), at('b', 'Function', null, 2), at('c', 'File', 'src/file.c', 1), at('d', 'Section', 'docs/x.md', 1)];
  assert.deepEqual(
    rankDefinitions(items, { folder: '/repo', filePath: '/repo/src/main.c' }).map((r) => [r.file, r.name]),
    [['/repo/src/abs.c', 'a']],
  );
});

/** search_graph's table as CBM gives it: the rows have no line when `start` is null. */
const table = (rows) => ({ cols: ['name', 'label', 'file_path', 'start_line', 'qualified_name'], rows });

test('a symbol the search found without its line is asked for through get_code_snippet', async () => {
  const calls = [];
  const deps = {
    folderOf: () => ({ projectId: 'p', folder: '/repo' }),
    query: async (projectId, folder, tool, args) => {
      calls.push([projectId, folder, tool, args]);
      if (tool === 'search_graph')
        return table([
          ['add', 'Function', null, null, 'src.util.add'],
          ['add', 'Function', 'lib/x.c', 4, 'lib.x.add'],
        ]);
      return { name: 'add', label: 'Function', file_path: 'src/util.c', start_line: 12, end_line: 14 };
    },
  };
  const found = await findDefinitionInGraph(deps, '/repo/src/main.c', ' add ');
  assert.deepEqual(
    calls.map((c) => c[2]),
    ['search_graph', 'get_code_snippet'],
  );
  assert.deepEqual(calls[1][3], { qualified_name: 'src.util.add', source_mode: 'outline', max_lines: 1 });
  assert.deepEqual(
    found.locations.map((l) => [l.file, l.line]),
    [
      ['/repo/src/util.c', 12],
      ['/repo/lib/x.c', 4],
    ],
  );
});

test('a symbol whose snippet has no line, or whose snippet fails, is left as the search gave it', async () => {
  const deps = (snippet) => ({
    folderOf: () => ({ projectId: 'p', folder: '/repo' }),
    query: async (projectId, folder, tool) => {
      if (tool === 'search_graph')
        return table([
          ['add', 'Function', 'src/util.c', null, 'src.util.add'],
          ['add', 'Function', 'src/other.c', null, 'src.other.add'],
        ]);
      return snippet();
    },
  });
  const noLine = await findDefinitionInGraph(
    deps(() => ({ name: 'add' })),
    '/repo/src/main.c',
    'add',
  );
  assert.deepEqual(
    noLine.locations.map((l) => [l.file, l.line]),
    [
      ['/repo/src/other.c', 1],
      ['/repo/src/util.c', 1],
    ],
  );
  const failing = await findDefinitionInGraph(
    deps(() => {
      throw new Error('tool failed');
    }),
    '/repo/src/main.c',
    'add',
  );
  assert.deepEqual(
    failing.locations.map((l) => l.line),
    [1, 1],
  );
});

test('the graph ignores case: the names written the same way come alone, the others only when there is none', async () => {
  const deps = {
    folderOf: () => ({ projectId: 'p', folder: '/repo' }),
    query: async () =>
      table([
        ['status', 'Variable', 'src/a.c', 2, 'a.status'],
        ['Status', 'Type', 'src/b.c', 5, 'b.Status'],
      ]),
  };
  const names = async (word) => (await findDefinitionInGraph(deps, '/repo/src/main.c', word)).locations.map((l) => l.name);
  assert.deepEqual(await names('Status'), ['Status']);
  assert.deepEqual(await names('STATUS'), ['Status', 'status']);
});

test('only the first five symbols without a line are asked for', async () => {
  const asked = [];
  const rows = Array.from({ length: 8 }, (_, i) => [`f${i}`, 'Function', `src/f${i}.c`, null, `q.f${i}`]);
  const deps = {
    folderOf: () => ({ projectId: 'p', folder: '/repo' }),
    query: async (projectId, folder, tool, args) => {
      if (tool === 'search_graph') return table(rows);
      asked.push(args.qualified_name);
      return { name: 'x', start_line: 3 };
    },
  };
  const found = await findDefinitionInGraph(deps, '/repo/src/main.c', 'f');
  assert.deepEqual(asked, ['q.f0', 'q.f1', 'q.f2', 'q.f3', 'q.f4']);
  assert.equal(found.locations.length, 8);
});

test('no definition in the graph says not-found; a failure without a code is an error', async () => {
  const folderOf = () => ({ projectId: 'p', folder: '/repo' });
  const empty = await findDefinitionInGraph({ folderOf, query: async () => table([]) }, '/repo/a.c', 'missing');
  assert.deepEqual(empty, { error: 'not-found', message: 'No definition of missing in the code graph' });
  const failed = await findDefinitionInGraph(
    {
      folderOf,
      query: async () => {
        throw new Error('graph is down');
      },
    },
    '/repo/a.c',
    'x',
  );
  assert.deepEqual(failed, { error: 'error', message: 'graph is down' });
  for (const word of [undefined, null, '', '   ', 'a b']) {
    assert.equal((await findDefinitionInGraph({ folderOf, query: async () => table([]) }, '/repo/a.c', word)).error, 'no-symbol', String(word));
  }
});

// --- locate ---

test('the login shell is asked once, and its PATH is the one the next calls get', async () => {
  const realExecFile = childProcess.execFile;
  const asked = [];
  childProcess.execFile = (program, args, options, callback) => {
    asked.push([program, args]);
    const mark = /printf '%s%s%s' '([^']+)'/.exec(args[3])[1];
    callback(null, `noise${mark}/login/bin:/usr/bin${mark}more noise`);
  };
  try {
    const first = await loginPath();
    const second = await loginPath();
    assert.equal(first, '/login/bin:/usr/bin');
    assert.equal(second, first);
    assert.equal(asked.length, 1);
    assert.deepEqual(asked[0][1].slice(0, 3), ['-l', '-i', '-c']);
    // locateServer without folders to look in searches that PATH first, then the usual folders.
    const seen = [];
    const server = {
      id: 'x',
      commands: [
        { bin: 'x-server', args: [] },
        { bin: 'x-other', args: [] },
      ],
    };
    const located = await locateServer(
      server,
      {},
      {
        exists: (file) => {
          seen.push(file);
          return file === path.join('/login/bin', 'x-other');
        },
      },
    );
    assert.deepEqual(located, { bin: 'x-other', path: path.join('/login/bin', 'x-other'), args: [] });
    assert.equal(seen[0], path.join('/login/bin', 'x-server'));
    assert.equal(asked.length, 1);
  } finally {
    childProcess.execFile = realExecFile;
  }
});

test('findExecutable takes a file that can run, and not a folder, a file without the right to run, or nothing', { skip: process.platform === 'win32' }, async () => {
  await inTempDir(async (dir) => {
    const runs = path.join(dir, 'runs');
    const plain = path.join(dir, 'plain');
    fs.writeFileSync(runs, '#!/bin/sh\n');
    fs.chmodSync(runs, 0o700);
    fs.writeFileSync(plain, 'text');
    fs.chmodSync(plain, 0o600);
    fs.mkdirSync(path.join(dir, 'folder'));
    assert.equal(findExecutable('runs', [dir]), runs);
    assert.equal(findExecutable('plain', [dir]), null);
    assert.equal(findExecutable('folder', [dir]), null);
    assert.equal(findExecutable('missing', [dir]), null);
  });
});

test('on Windows any file is taken as executable', async () => {
  await inTempDir(async (dir) => {
    const plain = path.join(dir, 'tool.exe');
    fs.writeFileSync(plain, 'text');
    fs.chmodSync(plain, 0o600);
    const real = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      assert.equal(findExecutable('tool.exe', [dir], { platform: 'win32' }), plain);
      assert.equal(findExecutable('nothing.exe', [dir], { platform: 'win32' }), null);
    } finally {
      Object.defineProperty(process, 'platform', real);
    }
  });
});

test('the login shell output is read between its markers, and is null without both or with nothing between', () => {
  assert.equal(parseLoginPath('no markers'), null);
  assert.equal(parseLoginPath(`${MARK}/a:/b`), null);
  assert.equal(parseLoginPath(`/a:/b${MARK}`), null);
  assert.equal(parseLoginPath(`x${MARK}${MARK}y`), null);
  assert.equal(parseLoginPath(`x${MARK} /a:/b ${MARK}y`), '/a:/b');
});

test('readLoginPath runs the shell of the user, or /bin/zsh on macOS and /bin/sh elsewhere, and is null when it printed nothing', async () => {
  const asked = [];
  const run = (stdout) => (program, args, options, callback) => {
    asked.push(program);
    const mark = /printf '%s%s%s' '([^']+)'/.exec(args[3])[1];
    callback(stdout === undefined ? new Error('timed out') : null, stdout === undefined ? undefined : `${mark}${stdout}${mark}`);
  };
  assert.equal(await readLoginPath({ shell: '/usr/bin/fish', run: run('/f/bin'), platform: 'linux' }), '/f/bin');
  assert.equal(await readLoginPath({ shell: '', run: run('/m/bin'), platform: 'darwin' }), '/m/bin');
  assert.equal(await readLoginPath({ shell: '', run: run('/l/bin'), platform: 'linux' }), '/l/bin');
  assert.equal(await readLoginPath({ shell: '/bin/sh', run: run(undefined), platform: 'linux' }), null);
  assert.equal(await readLoginPath({ shell: '/bin/sh', run: run('  '), platform: 'linux' }), null);
  assert.deepEqual(asked, ['/usr/bin/fish', '/bin/zsh', '/bin/sh', '/bin/sh', '/bin/sh']);
});

test('the search folders default to the PATH and the home of the process, and to nothing when it has no PATH', () => {
  assert.deepEqual(searchDirs().slice(0, 1), process.env.PATH.split(path.delimiter).slice(0, 1));
  const realPath = process.env.PATH;
  delete process.env.PATH;
  try {
    const dirs = searchDirs({ home: '/h', platform: 'linux' });
    assert.equal(dirs[0], path.join('/h', '.local', 'bin'));
  } finally {
    process.env.PATH = realPath;
  }
});

test('the search folders start with the app PATH when there is no login PATH', () => {
  const dirs = searchDirs({ login: null, envPath: ['/e1', '/e2'].join(path.delimiter), home: '/h', platform: 'linux' });
  assert.deepEqual(dirs.slice(0, 2), ['/e1', '/e2']);
  assert.equal(searchDirs({ envPath: '', home: '/h', platform: 'win32' }).includes(''), false);
});
