// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs shared/src/text-search.ts itself (test/project-search.test.js runs its classic copy).
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require(srcPaths.file('shared/src/text-search.ts'));

test('escapeRegExp escapes what a pattern reads as syntax', () => {
  assert.equal(T.escapeRegExp('a.b*c'), 'a\\.b\\*c');
  assert.equal(T.escapeRegExp(12), '12');
});

test('buildSearchRegExp: plain text, regex, case and whole word', () => {
  assert.throws(() => T.buildSearchRegExp(), /Type something to search for/);
  assert.throws(() => T.buildSearchRegExp({ query: '' }), /Type something to search for/);
  const plain = T.buildSearchRegExp({ query: 'a.b' });
  assert.equal(plain.flags, 'gi');
  assert.equal(plain.test('xA.Bx'), true);
  plain.lastIndex = 0;
  assert.equal(plain.test('axb'), false, 'the dot is a dot');
  assert.equal(T.buildSearchRegExp({ query: 'a', matchCase: true }).flags, 'g');
  assert.equal(T.buildSearchRegExp({ query: 'a+', isRegex: true }).test('caat'), true);
  const word = T.buildSearchRegExp({ query: 'cat', wholeWord: true });
  assert.deepEqual('cat concat cat2 cat écat'.match(word), ['cat', 'cat']);
  assert.throws(() => T.buildSearchRegExp({ query: '(', isRegex: true }), /^Error: Invalid regular expression: /);
  assert.throws(
    () => T.buildSearchRegExp({ query: '(', isRegex: true }),
    (err) => !/Invalid regular expression: Invalid regular expression/.test(err.message),
  );
});

test('matchesInLine lists the non-empty matches with UTF-16 columns', () => {
  const regex = T.buildSearchRegExp({ query: 'a', matchCase: true });
  assert.deepEqual(T.matchesInLine(regex, 'banana'), [
    { column: 1, length: 1, text: 'a' },
    { column: 3, length: 1, text: 'a' },
    { column: 5, length: 1, text: 'a' },
  ]);
  assert.equal(T.matchesInLine(regex, 'banana', 2).length, 2, 'a limit');
  const star = T.buildSearchRegExp({ query: 'a*', isRegex: true, matchCase: true });
  assert.deepEqual(
    T.matchesInLine(star, 'baa').map((m) => m.text),
    ['aa'],
    'empty matches are skipped, and the end stops it',
  );
  assert.deepEqual(
    T.matchesInLine(star, '\u{1F600}a').map((m) => [m.column, m.text]),
    [[2, 'a']],
    'an astral character moves two units',
  );
  assert.deepEqual(T.matchesInLine(star, ''), []);
  assert.equal(star.lastIndex, 0, 'the regex is left reset');
});

test('replacementFor: plain text, groups with their context, and preserved case', () => {
  assert.equal(T.replacementFor({ query: 'foo' }, 'foo', '$1'), '$1', 'a plain query takes the text as typed');
  assert.equal(T.replacementFor({ query: 'foo' }, 'foo', null), '');
  assert.equal(T.replacementFor({ query: 'foo', preserveCase: true }, 'FOO', 'bar'), 'BAR');
  const behind = { query: '(?<=x)(\\w+)', isRegex: true };
  assert.equal(T.replacementFor(behind, 'ab', '[$1]', { line: 'xab', column: 1 }), '[ab]', 'a lookbehind sees its line');
  assert.equal(T.replacementFor(behind, 'ab', '[$1]'), '[$1]', 'without its line the lookbehind finds nothing: the replace as typed');
  const word = { query: '(\\w+)', isRegex: true };
  assert.equal(T.replacementFor(word, 'ab', '[$1]'), '[ab]', 'no context: the text alone');
  assert.equal(T.replacementFor(word, 'ab', '[$1]', { line: 'zzz', column: 1 }), '[ab]', 'a context that matches something else falls back to the text');
  assert.equal(T.replacementFor(word, 'ab', '[$1]', { line: 5, column: 1 }), '[ab]', 'a bad line');
  assert.equal(T.replacementFor(word, 'ab', '[$1]', { line: 'xab', column: 1.5 }), '[ab]', 'a bad column');
  assert.equal(T.replacementFor({ query: 'a(b)', isRegex: true }, 'zzz', '<$1>'), '<$1>', 'text that does not match gives the replace as typed');
  assert.equal(T.replacementFor({ query: '(a)b', isRegex: true, preserveCase: true }, 'AB', 'x$1', { line: 'AB', column: 0 }), 'XA');
});

test('documentRegExp, findAllMatches, firstMatchAfter and nextMatchIndex work on a whole document', () => {
  const regex = T.documentRegExp({ query: '^a', isRegex: true, matchCase: true });
  assert.equal(regex.flags, 'gm');
  assert.deepEqual(
    T.findAllMatches('ab\nab', regex),
    [
      { from: 0, to: 1 },
      { from: 3, to: 4 },
    ],
    '^ at every line',
  );
  assert.equal(T.MATCH_LIMIT, 20000);

  const a = T.buildSearchRegExp({ query: 'a', matchCase: true });
  assert.deepEqual(
    T.findAllMatches('aaa', a, null, 2),
    [
      { from: 0, to: 1 },
      { from: 1, to: 2 },
    ],
    'a limit',
  );
  assert.deepEqual(T.findAllMatches('aXaXa', a, [{ from: 1, to: 4 }]), [{ from: 2, to: 3 }], 'inside a scope');
  assert.deepEqual(
    T.findAllMatches('aXaXa', a, []),
    [
      { from: 0, to: 1 },
      { from: 2, to: 3 },
      { from: 4, to: 5 },
    ],
    'an empty scope is the whole text',
  );
  assert.deepEqual(
    T.findAllMatches(
      'aaaa',
      a,
      [
        { from: 0, to: 1 },
        { from: 2, to: 4 },
      ],
      2,
    ),
    [
      { from: 0, to: 1 },
      { from: 2, to: 3 },
    ],
    'the limit stops the ranges',
  );
  const wide = T.buildSearchRegExp({ query: 'aa', matchCase: true });
  assert.deepEqual(T.findAllMatches('aaaa', wide, [{ from: 0, to: 3 }]), [{ from: 0, to: 2 }], 'a match that crosses the scope end is dropped');
  const star = T.buildSearchRegExp({ query: 'a*', isRegex: true, matchCase: true });
  assert.deepEqual(T.findAllMatches('baa', star), [{ from: 1, to: 3 }], 'empty matches are skipped, and the end stops it');
  assert.deepEqual(T.findAllMatches('baa', star, [{ from: 0, to: 100 }]), [{ from: 1, to: 3 }], 'a scope past the end still stops at the end');
  assert.equal(a.lastIndex, 0);

  const matches = [
    { from: 0, to: 2 },
    { from: 4, to: 6 },
    { from: 8, to: 10 },
  ];
  assert.equal(T.firstMatchAfter(matches, -1), 0);
  assert.equal(T.firstMatchAfter(matches, 2), 1);
  assert.equal(T.firstMatchAfter(matches, 5), 1);
  assert.equal(T.firstMatchAfter(matches, 20), 3);
  assert.equal(T.firstMatchAfter([], 0), 0);

  assert.equal(T.nextMatchIndex([], 0, 0, 1), -1);
  assert.equal(T.nextMatchIndex(matches, 0, 2, 1), 1, 'the first that starts at or after the selection end');
  assert.equal(T.nextMatchIndex(matches, 4, 6, 1), 2, 'the selected match itself is skipped');
  assert.equal(T.nextMatchIndex(matches, 4, 4, 1), 1, 'a cursor at the start of a match: that match');
  assert.equal(T.nextMatchIndex(matches, 8, 10, 1), 0, 'round the end');
  assert.equal(T.nextMatchIndex(matches, 4, 6, -1), 0);
  assert.equal(T.nextMatchIndex(matches, 8, 10, -1), 1);
  assert.equal(T.nextMatchIndex(matches, 0, 2, -1), 2, 'round the start');
});

test('documentReplacement expands groups at the match and keeps its case', () => {
  const regex = T.buildSearchRegExp({ query: '(\\w)b', isRegex: true, matchCase: true });
  assert.equal(T.documentReplacement(regex, { isRegex: true }, { text: 'xab', match: { from: 1, to: 3 } }, '<$1>'), '<a>');
  assert.equal(T.documentReplacement(regex, { isRegex: true }, { text: 'xab', match: { from: 0, to: 2 } }, '<$1>'), '<$1>', 'no match there: as typed');
  assert.equal(T.documentReplacement(regex, {}, { text: 'xab', match: { from: 1, to: 3 } }, '<$1>'), '<$1>', 'a plain query');
  assert.equal(T.documentReplacement(regex, {}, { text: 'xab', match: { from: 1, to: 3 } }, null), '');
  assert.equal(T.documentReplacement(regex, { preserveCase: true }, { text: 'XAB', match: { from: 1, to: 3 } }, 'cd'), 'CD');
});

test('expandReplacement reads the escapes and the groups as VS Code does', () => {
  const m = /(a)(b)?(?<name>c)/.exec('ac');
  const run = (replace, match = m) => T.expandReplacement(replace, match);
  assert.equal(run('x\\ny\\tz\\\\'), 'x\ny\tz\\');
  assert.equal(run('trailing\\'), 'trailing\\', 'a lone backslash at the end');
  assert.equal(run('\\q'), '\\q', 'an unknown escape stays');
  assert.equal(run("$$ $& $` $' $"), "$ ac $` $' $", 'dollar forms');
  assert.equal(run('$1-$2-$<name>-$<nope>'), 'a--c-$<nope>');
  assert.equal(T.expandReplacement('$<name>', /a/.exec('a')), '$<name>', 'no named groups at all');
  assert.equal(run('$3|$0|$9|$99'), 'c|$0|$9|$99', 'group numbers that do not exist stay as written');
  assert.equal(run('$10|$11'), 'a0|a1', 'two digits that are no group: the first digit and a number');
  assert.equal(run('$01'), 'a', 'two digits with a leading zero');
  assert.equal(run('$02'), '', 'a group that did not take part');
  assert.equal(T.expandReplacement('<$<opt>>', /(?<opt>x)?a/.exec('a')), '<>', 'a named group that did not take part');
  assert.equal(run('\\u$1 \\U$3 \\l$1 \\L$1'), 'A C a a', 'case operations apply to the next group');
  assert.equal(run('\\ux'), 'x', 'a case operation with no group after it is dropped');
  assert.equal(T.expandReplacement('\\U$&', /[a-z]+/.exec('xyz')), 'XYZ');
  assert.equal(T.expandReplacement('\\u\\l$&', /[a-z]+/.exec('xyz')), 'Xyz', 'the operations apply in order');
  assert.equal(T.expandReplacement('\\U$1\\L$1', /(ab)/.exec('ab')), 'ABab');
  assert.equal(T.expandReplacement('\\u\\u\\U$&', /xyz/.exec('xyz')), 'XYZ', 'more operations than characters');
  assert.equal(T.expandReplacement('\\u\\l$&', /xyz/.exec('xyz')), 'Xyz');
});

test('preserveCase writes a replacement in the case of what it replaces', () => {
  assert.equal(T.preserveCase('FOO', 'bar'), 'BAR');
  assert.equal(T.preserveCase('foo', 'BAR'), 'bar');
  assert.equal(T.preserveCase('Foo', 'bar'), 'Bar');
  assert.equal(T.preserveCase('fooBar', 'Baz'), 'baz');
  assert.equal(T.preserveCase('123', 'Bar'), 'Bar', 'no case to preserve');
  assert.equal(T.preserveCase('', 'bar'), 'bar');
  assert.equal(T.preserveCase('Foo', ''), '');
  assert.equal(T.preserveCase(null, 'x'), 'x');
  assert.equal(T.preserveCase('x', undefined), '');
  assert.equal(T.preserveCase('Foo-Bar', 'baz-qux'), 'Baz-Qux');
  assert.equal(T.preserveCase('FOO_bar', 'baz_QUX'), 'BAZ_qux');
  assert.equal(T.preserveCase('Foo-Bar', 'baz_qux'), 'Baz_qux', 'the parts of another separator: the whole');
  assert.equal(T.preserveCase('foo-bar', 'baz'), 'baz', 'a replacement with no separator');
  assert.equal(T.preserveCase('Foo-Bar_x', 'baz-qux_y'), 'Baz-qux_y', 'both separators: as a whole');
});

test('globListMatcher turns a typed list of globs into one test of a path', () => {
  assert.equal(T.globListMatcher(''), null);
  assert.equal(T.globListMatcher(undefined), null);
  assert.equal(T.globListMatcher(' , ,'), null);
  const m = T.globListMatcher('src, *.ts, docs/**, ./lib/*.js, /root.md, a?c, *.{png,jpg}, [ab].txt, [!c].md, build/, **/deep.json, back\\slash');
  const yes = ['src', 'src/a/b.js', 'app/src/x', 'file.ts', 'a/b/file.ts', 'docs/readme.md', 'docs/a/b/c.md', 'lib/m.js', 'root.md', 'abc', 'dir/abc', 'icon.png', 'icon.jpg', 'a.txt', 'b.txt', 'd.md', 'build/out.js', 'deep.json', 'a/b/deep.json', 'back/slash'];
  const no = ['other/docs/readme.md', 'lib/sub/m.js', 'sub/root.md', 'abbc', 'icon.gif', 'c.txt', 'c.md', 'lib/m.ts.bak.js2', 'docs'];
  for (const p of yes) assert.equal(m(p), true, p);
  for (const p of no) assert.equal(m(p), false, p);
  assert.equal(T.globListMatcher('x{y')('x{y'), true, 'an unclosed brace is a brace');
  assert.equal(T.globListMatcher('[d.o')('[d.o'), true, 'an unclosed bracket is a bracket');
  assert.equal(T.globListMatcher('*.{js,ts}, docs')('docs/a'), true, 'a comma inside braces does not split');
  assert.equal(T.globListMatcher('}a')('}a'), true, 'a closing brace with no opening one');
  assert.equal(T.globListMatcher('**')('anything/at/all'), true, 'a lone ** is anything');
  assert.equal(T.globListMatcher('a/**/b')('a/b'), true, '**/ is any number of folders, none too');
  assert.equal(T.globListMatcher('a/**/b')('a/x/y/b'), true);
  assert.equal(T.globListMatcher('a/*/b')('a/x/y/b'), false, '* stays in one folder');
});
