// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// formatter.ts, the rest: the globs of .prettierignore and of the overrides, how far up the configuration is looked for,
// .editorconfig sections and indentation, configuration files that are damaged or empty, overrides of odd shapes, and the
// ways a project's own Prettier answers: ignored, not a language of it, no configuration, a module that is the object itself.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createFormatter } = require(srcPaths.file('formatter'));
const { ignoreMatcher, editorconfigOptions, dataConfig, resolveOptions, matchesFiles } = require(srcPaths.file('formatter-config'));

const ROOT = path.join(__dirname, '..');
const posix = { skip: process.platform === 'win32' && 'POSIX paths' };

test('globs: ? is one character, a brace that never closes is itself, a pattern with a slash is the whole path, and what is not text matches nothing', () => {
  assert.equal(matchesFiles('a?.js', 'ab.js'), true);
  assert.equal(matchesFiles('a?.js', 'a/.js'), false);
  assert.equal(matchesFiles('a{b.js', 'a{b.js'), true);
  assert.equal(matchesFiles('a{b.js', 'ab.js'), false);
  assert.equal(matchesFiles('src/*.js', 'src/a.js'), true);
  assert.equal(matchesFiles('src/*.js', 'lib/src/a.js'), false, 'with a slash it starts at the folder');
  assert.equal(matchesFiles('*.js', 'lib/src/a.js'), true, 'without one it is any file of the name');
  assert.equal(matchesFiles([5, null, 'x.js'], 'x.js'), true);
  assert.equal(matchesFiles([5, null], 'x.js'), false);
  assert.equal(matchesFiles(undefined, 'x.js'), false);
  assert.equal(matchesFiles('docs/**/*.md', 'docs/a/b.md'), true);
  assert.equal(matchesFiles('docs/**', 'docs/a/b.md'), true, 'two stars at the end cross folders too');
  assert.equal(matchesFiles('docs/*', 'docs/a/b.md'), false);
  const ignored = ignoreMatcher(['file?.log', '# note', '', 'a{b']);
  assert.deepEqual([ignored('x/file1.log'), ignored('x/file12.log'), ignored('a{b'), ignored('ab')], [true, false, true, false]);
});

test("the configuration is looked for in the file's folder and up to the top, or five folders up without a top, or to the disk root", posix, () => {
  const asked = [];
  const readFile = (file) => {
    asked.push(path.dirname(file));
    throw new Error('none');
  };
  editorconfigOptions('/a/b/c/d/e/f/g.js', null, { readFile });
  assert.deepEqual(asked, ['/a/b/c/d/e/f', '/a/b/c/d/e', '/a/b/c/d', '/a/b/c', '/a/b']);
  asked.length = 0;
  editorconfigOptions('/a/b/c/d/e/f/g.js', '/a/b/c/d', { readFile });
  assert.deepEqual(asked, ['/a/b/c/d/e/f', '/a/b/c/d/e', '/a/b/c/d']);
  asked.length = 0;
  editorconfigOptions('/g.js', null, { readFile });
  assert.deepEqual(asked, ['/']);
});

test('.editorconfig: a section may start with a slash, a tab indentation takes the tab width, and a width alone is the width', () => {
  const read = (text) => (file) => {
    if (!file.endsWith('.editorconfig')) throw new Error('none');
    return text;
  };
  const options = (text, rel = 'src/a.js') => editorconfigOptions(`/w/${rel}`, '/w', { readFile: read(text) });
  assert.deepEqual(options('[/src/*.js]\nindent_style = space\nindent_size = 3\n'), { useTabs: false, tabWidth: 3 });
  assert.deepEqual(options('[/src/*.js]\nindent_style = space\n', 'lib/a.js'), {}, 'a section of another folder');
  assert.deepEqual(options('[*]\nindent_size = tab\ntab_width = 8\n'), { tabWidth: 8 });
  assert.deepEqual(options('[*]\ntab_width = 6\n'), { tabWidth: 6 });
  assert.deepEqual(options('[*]\nindent_size = tab\n'), {});
  assert.deepEqual(options('key = outside any section\n[*]\nmax_line_length = off\nend_of_line = cr\n'), { endOfLine: 'cr' });
  // A value holds no line end, a line needs a key before its "=", and a comment ends with its line.
  assert.deepEqual(options('[*]\nindent_size = 2\u20283\n= 4\nwords\n'), {});
  assert.deepEqual(options('[*] # all\n# c\u2028tab_width = 6 ; six\n'), {});
  assert.deepEqual(options('[*]\ntab_width = 6 ; six # and more\n'), { tabWidth: 6 });
});

test('a configuration file that is damaged is an error naming the file, and one that is empty or a plain value is no options', () => {
  const dir = path.join(os.tmpdir(), 'ax-format-data');
  const at = (name) => path.join(dir, name);
  const only = (name, text, extra = {}) => dataConfig(at('a.js'), dir, { exists: (file) => file === at(name), readFile: () => text, ...extra });
  assert.throws(
    () => only('.prettierrc.json', '{ not json'),
    (err) => err.message.startsWith(`${at('.prettierrc.json')}: `),
  );
  assert.throws(
    () =>
      only('.prettierrc', 'a: [', {
        parseYaml: () => {
          throw new Error('bad yaml');
        },
      }),
    /\.prettierrc: bad yaml$/,
  );
  assert.deepEqual(only('.prettierrc', '', { parseYaml: () => null }).options, {});
  assert.deepEqual(only('.prettierrc.yaml', 'semi', { parseYaml: () => 'semi' }).options, {});
  assert.deepEqual(only('.prettierrc.yml', 'semi: false', { parseYaml: () => ({ semi: false }) }).options, { semi: false });
});

test('a package.json that cannot be read, or whose prettier key is null, is no configuration or an empty one', () => {
  const dir = path.join(os.tmpdir(), 'ax-format-data');
  const pkg = path.join(dir, 'package.json');
  const only = (text) => dataConfig(path.join(dir, 'a.js'), dir, { exists: (file) => file === pkg, readFile: () => text });
  assert.equal(only('{ broken'), null);
  assert.equal(only('{"name": "x"}'), null);
  assert.deepEqual(only('{"prettier": null}'), { options: {}, file: pkg, dir });
});

test('overrides: only a list counts, an entry that is nothing is skipped, an excluded file is left out, and an override with no options changes nothing', () => {
  const config = (overrides) => ({ options: { semi: true, overrides }, dir: '/w' });
  assert.deepEqual(resolveOptions(config({ files: '*.js', options: { semi: false } }), '/w/a.js'), { semi: true });
  assert.deepEqual(resolveOptions(config(undefined), '/w/a.js'), { semi: true });
  assert.deepEqual(resolveOptions(config([null, { files: '*.js' }, { files: '*.js', excludeFiles: '*.min.js', options: { semi: false } }]), '/w/a.min.js'), { semi: true });
  assert.deepEqual(resolveOptions(config([null, { files: '*.js' }, { files: '*.js', excludeFiles: '*.min.js', options: { semi: false } }]), '/w/a.js'), { semi: false });
  assert.deepEqual(resolveOptions({ options: { plugins: ['x'], $schema: 'y', tabWidth: 3 }, dir: '/w' }, '/w/a.js'), { tabWidth: 3 });
});

const FAKE = (esModule) => `const path = require('path');
module.exports = { ${esModule ? '__esModule: true,' : ''}
  getFileInfo: async (file, options) => ({ ignored: file.includes('ignored'), inferredParser: file.includes('unknown') ? null : 'babel', ignorePath: options.ignorePath }),
  resolveConfig: async (file) => (file.includes('plain') ? null : { semi: false }),
  format: async (text, options) => 'PROJECT:' + path.basename(options.filepath),
};`;

async function withProject(files, fn) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ax-format-cov2-')));
  try {
    for (const [rel, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), text);
    }
    return await fn(dir, createFormatter({ folderOf: (file) => (file.startsWith(dir) ? { projectId: 'p', folder: dir } : null), log: { warn() {} } }));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const prettierFiles = (esModule) => ({
  'node_modules/prettier/package.json': JSON.stringify({ name: 'prettier', main: 'index.js' }),
  'node_modules/prettier/index.js': FAKE(esModule),
  '.prettierignore': 'nothing-here\n',
});

test("a project's Prettier says a file is ignored, or is not a language of it, or has no configuration, and its module may be the object itself", async () => {
  for (const esModule of [false, true]) {
    await withProject(prettierFiles(esModule), async (dir, formatter) => {
      const format = (name) => formatter.format({ filePath: path.join(dir, name), text: 'x' });
      assert.deepEqual(await format('a.js'), { formatted: 'PROJECT:a.js', by: 'project' });
      assert.deepEqual(await format('ignored.js'), { ignored: true, message: 'Ignored by .prettierignore' });
      assert.deepEqual(await format('unknown.js'), { unsupported: true });
      assert.deepEqual(await format('plain.js'), { formatted: 'PROJECT:plain.js', by: 'project' });
    });
  }
});

test("a Prettier that is not inside the folder is not the project's: the app's formats, with the editor's line ending", async () => {
  const folder = path.join(ROOT, 'scripts');
  const formatter = createFormatter({ folderOf: () => ({ projectId: 'p', folder }), log: { warn() {} } });
  const result = await formatter.format({ filePath: path.join(folder, 'x.json'), text: '{"a":1,\n"b":2}', eol: '\r\n' });
  assert.deepEqual(result, { formatted: '{ "a": 1, "b": 2 }\r\n', by: 'app' });
});

test('a file in no folder of the project is formatted by the app, and its own folder is where .prettierignore is read', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ax-format-cov2-')));
  try {
    fs.writeFileSync(path.join(dir, '.prettierignore'), 'skipped.json\n');
    const formatter = createFormatter({ folderOf: () => null, log: { warn() {} } });
    assert.deepEqual(await formatter.format({ filePath: path.join(dir, 'skipped.json'), text: '{}' }), { ignored: true, message: 'Ignored by .prettierignore' });
    assert.equal((await formatter.format({ filePath: path.join(dir, 'kept.json'), text: '{"a":1}' })).by, 'app');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a project's Prettier module that cannot format as Prettier does is an error, not a crash", async () => {
  const files = { ...prettierFiles(false), 'node_modules/prettier/index.js': 'module.exports = { format: async () => "x" };' };
  await withProject(files, async (dir, formatter) => {
    assert.deepEqual(await formatter.format({ filePath: path.join(dir, 'a.js'), text: 'x' }), { error: 'failed', message: 'Not a Prettier module' });
  });
});
