// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of commit-message.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const { subject, generate } = require('./helpers/commit-message-world');

const reindented = ['diff --git a/src/a.js b/src/a.js', 'index 1..2 100644', '--- a/src/a.js', '+++ b/src/a.js', '@@ -1,2 +1,3 @@', '-const a = {b: 1,', '-  c: 2};', '+const a = {', '+    b: 1, c: 2', '+};', ''].join('\n');

test('changes of whitespace alone are style', () => {
  assert.equal(subject([['M', 'src/a.js', 3, 2]], reindented), 'style(a): update a.js');
  // Where indentation means something it is not just style.
  assert.equal(subject([['M', 'src/a.py', 3, 2]], reindented), 'fix(a): update a.py');
  // One hunk with a real change is enough to say otherwise.
  assert.equal(subject([['M', 'src/a.js', 4, 3]], `${reindented}@@ -9 +10 @@\n-x = 1\n+x = 2\n`), 'fix(a): update a.js');
  // No diff text (too large to read): the line counts decide.
  assert.equal(subject([['M', 'src/a.js', 3, 2]]), 'fix(a): update a.js');
  assert.equal(
    subject(
      [
        ['M', 'src/a.js', 3, 2],
        ['M', 'lib.so', '-'],
      ],
      `${reindented}Binary files a/lib.so and b/lib.so differ\n`,
    ),
    'fix: update a.js',
  );
});

test('scope: the workspace several files share', () => {
  assert.equal(
    generate([
      ['M', 'apps/desktop/a.js'],
      ['M', 'apps/desktop/public/b.js'],
    ]).scope,
    'desktop',
  );
  assert.equal(
    generate([
      ['M', 'apps/mobile/src/a.ts'],
      ['M', 'apps/mobile/src/b.ts'],
    ]).scope,
    'mobile',
  );
  assert.equal(
    generate([
      ['M', 'packages/shared/a.js'],
      ['M', 'packages/shared/a.d.ts'],
    ]).scope,
    'shared',
  );
});

test('scope: none for two workspaces, or in and out of one', () => {
  assert.equal(
    generate([
      ['M', 'apps/desktop/a.js'],
      ['M', 'apps/mobile/b.ts'],
    ]).scope,
    null,
  );
  assert.equal(
    generate([
      ['M', 'apps/desktop/a.js'],
      ['M', 'tools/b.js'],
    ]).scope,
    null,
  );
  assert.equal(
    generate([
      ['M', 'src/a.js'],
      ['M', 'tools/b.js'],
    ]).scope,
    null,
  );
  assert.equal(
    generate([
      ['R100', 'apps/mobile/a.js', 'apps/desktop/a.js'],
      ['M', 'apps/desktop/b.js'],
    ]).scope,
    null,
  );
});

test('scope: documentation that comes with other files does not count', () => {
  assert.equal(
    generate([
      ['M', 'apps/desktop/a.js'],
      ['M', 'apps/desktop/b.js'],
      ['M', 'README.md'],
    ]).scope,
    'desktop',
  );
  assert.equal(
    generate([
      ['M', 'apps/desktop/git.js'],
      ['M', 'AGENTS.md'],
    ]).scope,
    'desktop',
  );
});

test('scope: the deepest shared folder that says something', () => {
  assert.equal(
    generate([
      ['M', 'src/auth/login.js'],
      ['M', 'src/auth/logout.js'],
    ]).scope,
    'auth',
  );
  assert.equal(
    generate([
      ['M', 'tools/src/a.js'],
      ['M', 'tools/src/b.js'],
    ]).scope,
    'tools',
  );
  assert.equal(
    generate([
      ['M', 'src/a.js'],
      ['M', 'src/b.js'],
    ]).scope,
    null,
  );
});

test('scope: one file gives its name, unless the name says little', () => {
  assert.equal(generate([['M', 'apps/desktop/git-actions.js']]).scope, 'git-actions');
  assert.equal(generate([['M', 'apps/desktop/public/index.html']]).scope, 'desktop');
  assert.equal(subject([['M', 'apps/desktop/package.json']]), 'build(desktop): update package.json');
  assert.equal(subject([['M', 'README.md']]), 'docs: update README.md');
  assert.equal(subject([['M', '.gitignore']]), 'chore: update .gitignore');
  assert.equal(generate([['M', 'src/a-file-with-a-very-long-name-indeed.js']]).scope, null);
});

test('scope: never the type again', () => {
  assert.equal(
    subject([
      ['M', 'docs/a.md'],
      ['M', 'docs/b.md'],
    ]),
    'docs: update a.md and b.md',
  );
  assert.equal(
    subject([
      ['M', 'test/a.js'],
      ['M', 'test/b.js'],
    ]),
    'test: update a.js and b.js',
  );
});

test('renames', () => {
  assert.equal(subject([['R100', 'src/old.js', 'src/new.js']]), 'refactor(new): rename old.js to new.js');
  assert.equal(subject([['R090', 'src/a.js', 'lib/a.js', 1, 1]]), 'refactor(a): rename src/a.js to lib/a.js');
  assert.equal(subject([['R100', 'docs/a.md', 'docs/b.md']]), 'docs(b): rename a.md to b.md');
  assert.equal(
    subject([
      ['R100', 'apps/desktop/public/a.js', 'apps/desktop/public/c.js'],
      ['R100', 'apps/desktop/public/b.js', 'apps/desktop/public/d.js'],
    ]),
    'refactor(desktop): rename 2 files in public',
  );
  assert.equal(
    generate([
      ['R100', 'src/old.js', 'src/new.js'],
      ['A', 'src/c.js'],
    ]).body,
    'Added:\n- src/c.js (+1 -0)\n\nRenamed:\n- src/old.js -> src/new.js (+0 -0)',
  );
});

test('files with the same name are told apart by their folders', () => {
  assert.equal(
    subject([
      ['M', 'src/a/index.js'],
      ['M', 'src/b/index.js'],
    ]),
    'fix: update a/index.js and b/index.js',
  );
});

test('the body groups the files with their line counts', () => {
  const result = generate([
    ['M', 'src/b.js', 3, 1],
    ['A', 'src/a.js', 12],
    ['D', 'src/c.js', 0, 40],
    ['A', 'src/logo.png', '-'],
  ]);
  assert.equal(result.body, ['Added:', '- src/a.js (+12 -0)', '- src/logo.png (binary)', '', 'Modified:', '- src/b.js (+3 -1)', '', 'Deleted:', '- src/c.js (+0 -40)'].join('\n'));
  assert.equal(result.message, `${result.subject}\n\n${result.body}`);
  assert.equal(result.files, 4);
});

test('one file needs no body', () => {
  const result = generate([['M', 'src/a.js']]);
  assert.equal(result.body, '');
  assert.equal(result.message, result.subject);
});

test('many files are counted, and the body is capped with a total', () => {
  const entries = [];
  for (let i = 0; i < 40; i += 1) entries.push(['M', `apps/desktop/public/m${String(i).padStart(2, '0')}.js`, 2, 1]);
  entries.push(['D', 'apps/desktop/public/gone.js', 0, 5], ['M', 'apps/desktop/main.js', 1, 0]);
  const result = generate(entries);
  assert.equal(result.subject, 'refactor(desktop): update 42 files');
  const listed = result.body.split('\n').filter((line) => /^- apps/.test(line));
  assert.equal(listed.length, 20);
  assert.match(result.body, /Modified:\n- apps\/desktop\/main\.js \(\+1 -0\)/);
  assert.match(result.body, /- and 22 more\n/);
  assert.match(result.body, /Deleted:\n- apps\/desktop\/public\/gone\.js \(\+0 -5\)/);
  assert.match(result.body, /\n\n42 files changed, \+81 -45$/);

  // "in apps" would say nothing.
  const bump = generate(['desktop/package.json', 'desktop/package-lock.json', 'mobile/package.json'].map((file) => ['M', `apps/${file}`]));
  assert.equal(bump.subject, 'build: update 3 files');

  const added = generate([1, 2, 3].map((i) => ['A', `apps/desktop/public/n${i}.js`]));
  assert.equal(added.subject, 'feat(desktop): add 3 files in public');
});

test('the subject never passes 72 characters', () => {
  const long = 'a-component-with-a-name-that-goes-on-and-on-and-on';
  const two = generate([
    ['M', `apps/desktop/public/${long}-one.js`],
    ['M', `apps/desktop/public/${long}-two.js`],
  ]);
  assert.equal(two.subject, 'fix(desktop): update 2 files in public');
  const one = generate([['M', `src/${long}-${long}.js`]]);
  assert.equal([...one.subject].length, 72);
  assert.ok(one.subject.endsWith('…'));
});

test('a control character in a file name stays out of the message', () => {
  const result = generate([
    ['M', 'src/a\nb.js'],
    ['M', 'src/c.js'],
  ]);
  assert.equal(result.subject, 'fix: update a?b.js and c.js');
  assert.equal(result.body.split('\n').length, 3);
});

test('binary files alone are a chore', () => {
  const result = generate([['M', 'resources/model.dat', '-']]);
  assert.equal(result.subject, 'chore(model): update model.dat');
});

test('the same changes give the same message, in whatever order git lists them', () => {
  const entries = [
    ['M', 'src/b.js', 3, 1],
    ['A', 'src/a.js', 12],
    ['D', 'src/c.js', 0, 40],
  ];
  assert.deepEqual(generate(entries), generate(entries));
  assert.deepEqual(generate(entries), generate([...entries].reverse()));
});
