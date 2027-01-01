// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's work on text, with nothing drawn: its line commands, languages, colours, symbols and several cursors.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addCursor, allOccurrences, eraseAll, lineEnds, moveAll, nextOccurrence, typeAll } from '../../../src/views/files/editor-cursors';
import { cursorAt, selectedIn, textIn, withBox, type Doc } from '../../../src/views/files/editor-doc';
import { colouredAs, commentsOf, LANGUAGE_NAMES, languageOf } from '../../../src/views/files/editor-language';
import { changeCase, convertIndentation, copyLines, deleteDuplicates, deleteLines, indentLines, insert, joinLines, moveLines, newLine, outdentLines, selectedSpan, sortLines, toggleBlockComment, toggleLineComment, trimTrailing, wordAt } from '../../../src/views/files/editor-lines';
import { AT_TOP, cursorOf } from '../../../src/views/files/editor-status';
import { folded, symbolsOf } from '../../../src/views/files/editor-symbols';
import { tokenize } from '../../../src/views/files/editor-tokens';

const doc = (text: string, from = 0, to = from): Doc => ({ text, from, to });
const all = (text: string): Doc => doc(text, 0, text.length);
const spaces = { insertSpaces: true, size: 2 };
const tabs = { insertSpaces: false, size: 4 };

test('with no textarea there is nothing to run on, read or place', () => {
  let ran = 0;
  withBox(null, () => {
    ran += 1;
  });
  assert.deepEqual([ran, textIn(null), selectedIn(null), cursorOf(null)], [0, '', '', AT_TOP]);
});

test('lines are sorted, made unique and trimmed, the selected ones or all', () => {
  assert.equal(sortLines(doc('b\na\nc'), false)?.text, 'a\nb\nc');
  assert.equal(sortLines(doc('b\na\nc'), true)?.text, 'c\nb\na');
  assert.equal(sortLines(doc('a\nb'), false), null);
  assert.deepEqual(sortLines(doc('z\nb\na\ny', 2, 5), false), { text: 'z\na\nb\ny', from: 2, to: 5 });
  assert.equal(deleteDuplicates(doc('a\nb\na', 4))?.text, 'a\nb');
  assert.equal(trimTrailing(doc('a \t\nb  ', 1))?.text, 'a\nb');
  assert.deepEqual(selectedSpan(doc('a\nb\nc', 0, 4)), { first: 0, last: 1 });
  assert.deepEqual(selectedSpan(doc('a\nb\nc', 0, 5)), { first: 0, last: 2 });
});

test('lines are joined with one space, their indentation gone', () => {
  assert.equal(joinLines(doc('one  \n   two\nthree'))?.text, 'one two\nthree');
  assert.equal(joinLines(all('one\n\ntwo'))?.text, 'one two');
  assert.equal(joinLines(doc('last')), null);
});

test('the case of the selection or of the word changes', () => {
  assert.equal(wordAt('a  b', 2), null);
  assert.deepEqual(wordAt('ab cd', 4), { from: 3, to: 5 });
  assert.equal(changeCase(doc('ab cd', 1), 'upper')?.text, 'AB cd');
  assert.equal(changeCase(doc('AB', 1), 'upper'), null);
  assert.equal(changeCase(doc('a  b', 2), 'upper'), null);
  assert.equal(changeCase(all('AB CD'), 'lower')?.text, 'ab cd');
  assert.deepEqual(changeCase(all('ab cd'), 'title'), { text: 'Ab Cd', from: 0, to: 5 });
});

test('lines move, are copied and deleted', () => {
  assert.equal(moveLines(doc('a\nb', 0), -1), null);
  assert.equal(moveLines(doc('a\nb', 2), 1), null);
  assert.deepEqual(moveLines(doc('a\nb\nc', 2), -1), { text: 'b\na\nc', from: 0, to: 0 });
  assert.deepEqual(moveLines(doc('a\nb\nc', 2), 1), { text: 'a\nc\nb', from: 4, to: 4 });
  assert.deepEqual(copyLines(doc('a\nb', 0), 1), { text: 'a\na\nb', from: 2, to: 2 });
  assert.deepEqual(copyLines(doc('a\nb', 0), -1), { text: 'a\na\nb', from: 0, to: 0 });
  assert.deepEqual(deleteLines(doc('a\nbb\nc', 3)), { text: 'a\nc', from: 2, to: 2 });
  assert.deepEqual(deleteLines(doc('only')), { text: '', from: 0, to: 0 });
  assert.deepEqual(deleteLines(doc('a\nb', 2)), { text: 'a', from: 0, to: 0 });
});

test('a line comment goes on and comes off, at the least indentation', () => {
  const on = toggleLineComment(all('  a\n\n    b'), '//');
  assert.equal(on?.text, '  // a\n\n  //   b');
  assert.equal(toggleLineComment(all(on.text), '//')?.text, '  a\n\n    b');
  assert.equal(toggleLineComment(doc('#a'), '#')?.text, 'a');
  assert.equal(toggleLineComment(doc(''), '#')?.text, '# ');
});

test('a block comment goes around the line or the selection, and comes off', () => {
  const around = ['/*', '*/'] as const;
  const on = toggleBlockComment(doc('  a\nb', 2), around);
  assert.equal(on.text, '  /* a */\nb');
  assert.equal(toggleBlockComment(on, around).text, '  a\nb');
  assert.equal(toggleBlockComment(doc('ab', 0, 1), around).text, '/* a */b');
});

test('indentation goes in, out and over to tabs or spaces', () => {
  assert.equal(indentLines(all('a\n\nb'), spaces)?.text, '  a\n  \n  b');
  assert.equal(indentLines(doc('a'), tabs)?.text, '\ta');
  assert.equal(outdentLines(all('\ta\n    b\nc'), spaces)?.text, 'a\n  b\nc');
  assert.equal(outdentLines(doc('c'), spaces), null);
  assert.equal(convertIndentation(doc('    a\nb'), tabs)?.text, '\ta\nb');
  assert.equal(convertIndentation(doc('\ta'), { insertSpaces: true, size: 2 })?.text, '  a');
});

test('a bare cursor stays with the text of its line when the line changes at its start', () => {
  assert.equal(indentLines(doc(''), spaces)?.from, 2);
  assert.equal(indentLines(doc('ab', 1), spaces)?.from, 3);
  assert.equal(outdentLines(doc('  ab', 3), spaces)?.from, 1);
  assert.equal(outdentLines(doc('    ab', 1), spaces)?.from, 1);
  assert.equal(toggleLineComment(doc('ab', 2), '//')?.from, 5);
  assert.equal(toggleLineComment(doc('  ab', 0), '//')?.from, 0);
});

test('Enter keeps the indentation, and goes one step in after an opening bracket', () => {
  assert.deepEqual(insert(doc('ac', 1), 'b'), cursorAt('abc', 2));
  assert.equal(newLine(doc('  a', 3), spaces).text, '  a\n  ');
  assert.equal(newLine(doc('f(', 2), spaces).text, 'f(\n  ');
  assert.deepEqual(newLine(doc('  {}', 3), spaces), { text: '  {\n    \n  }', from: 8, to: 8 });
});

test('a file is known by its language, and its comments by it', () => {
  assert.equal(LANGUAGE_NAMES[0], 'C#');
  assert.equal(languageOf('a.unknown'), 'Markdown');
  assert.equal(colouredAs('a.unknown'), null);
  assert.equal(colouredAs('a.py'), 'Python');
  assert.deepEqual(commentsOf('Python'), { line: '#' });
  assert.deepEqual(commentsOf('Diff'), {});
});

/** The coloured pieces with their words. */
const colours = (text: string, language: Parameters<typeof tokenize>[1]): [string, string][] => tokenize(text, language).map(([from, to, capture]) => [capture, text.slice(from, to)]);

test('comments, strings, numbers and names are coloured by their words', () => {
  assert.deepEqual(colours('# a\nx=1 # b\na#c', 'Shell'), [
    ['comment', '# a'],
    ['number', '1'],
    ['comment', '# b'],
  ]);
  assert.deepEqual(colours('/* a */ /* open', 'Go'), [
    ['comment', '/* a */'],
    ['comment', '/* open'],
  ]);
  assert.deepEqual(colours('"a\\"b" "open\n`two\nlines` "end', 'Go'), [
    ['string', '"a\\"b"'],
    ['string', '"open'],
    ['string', '`two\nlines`'],
    ['string', '"end'],
  ]);
  assert.deepEqual(colours("'''\nx\n'''", 'Python'), [['string', "'''\nx\n'''"]]);
  assert.deepEqual(colours("fn f<'a>() -> String { Some(true); MAX }", 'Rust'), [
    ['keyword', 'fn'],
    ['type', 'String'],
    ['function', 'Some'],
    ['constant', 'true'],
  ]);
  assert.deepEqual(colours('{"a": "b", "n": 1.5}', 'JSON'), [
    ['property', '"a"'],
    ['string', '"b"'],
    ['property', '"n"'],
    ['number', '1.5'],
  ]);
  assert.deepEqual(colours('SELECT a FROM t', 'SQL'), [
    ['keyword', 'SELECT'],
    ['keyword', 'FROM'],
  ]);
  assert.deepEqual(colours('key-name: x', 'YAML'), [['property', 'key-name']]);
  assert.deepEqual(colours('<a href="x"> 1 < 2', 'HTML'), [
    ['keyword', '<a'],
    ['property', 'href'],
    ['string', '"x"'],
    ['number', '1'],
    ['number', '2'],
  ]);
});

test('a diff is coloured by how its lines start', () => {
  assert.deepEqual(colours('@@ x\n+a\n-b\n c', 'Diff'), [
    ['function', '@@ x'],
    ['string', '+a'],
    ['keyword', '-b'],
  ]);
});

const named = (text: string, language: Parameters<typeof symbolsOf>[1]): string[] => symbolsOf(text, language).map((symbol) => [symbol.kind, symbol.name, symbol.container].filter(Boolean).join(' '));

test('the symbols of code are its declarations and methods, each in the one around it', () => {
  const code = ['export default class Box {', '', 'export default', '  open(at: number): void {', '  }', '}', 'const run = async () => {', 'let f = function () {', 'var x = 1', 'func (r T) Name() {', 'pub fn go_() {}', '// function no() {', 'if (x) {', 'new Thing() {', 'class', 'const = 1', 'interface Shape {'].join(
    '\n',
  );
  assert.deepEqual(named(code, 'TypeScript'), ['class Box', 'method open Box', 'function run', 'function f', 'function Name', 'function go_', 'interface Shape']);
  // Its type may be a pointer or have parameters of its own.
  assert.deepEqual(named('char * name() {', 'C++'), ['method name']);
});

test('headings, keys, rules, tables, stages and shell functions are symbols too', () => {
  assert.deepEqual(named('# One\n## Two\n#\n## \n# Three', 'Markdown'), ['heading One', 'heading Two One', 'heading Three']);
  assert.deepEqual(named('a {\n}\n{\n', 'CSS'), ['selector a', 'selector {']);
  assert.deepEqual(named('{\n  "a": {\n      "b": 1\n  }\n}', 'JSON'), ['key a']);
  assert.deepEqual(named('a: 1\n  b: 2\n# c\n- d', 'YAML'), ['key a']);
  assert.deepEqual(named('[one]\n[[two]]\nx = 1', 'TOML'), ['module one', 'module two']);
  assert.deepEqual(named('FROM node AS build\nfrom alpine\nFROM x AS\nRUN x\nFROM', 'Dockerfile'), ['module build', 'module from alpine', 'module FROM x AS']);
  assert.deepEqual(named('one() {\n}\nfunction two {\necho', 'Shell'), ['function one', 'function two']);
});

test('folded, each line at the least indentation says how many its block hides', () => {
  assert.deepEqual(folded('a\n  b\n  c\n\nd'), [
    { line: 0, text: 'a', hidden: 2 },
    { line: 4, text: 'd', hidden: 0 },
  ]);
  assert.deepEqual(folded(''), [{ line: 0, text: '', hidden: 0 }]);
});

test('occurrences are taken one by one, or all', () => {
  assert.deepEqual(allOccurrences(doc('aa b aa', 0)), [
    { from: 0, to: 2 },
    { from: 5, to: 7 },
  ]);
  assert.deepEqual(allOccurrences(doc('  ', 1)), []);
  assert.equal(allOccurrences(doc('ab ab', 0, 2)).length, 2);
  assert.deepEqual(nextOccurrence(doc('ab ab', 0), []), [{ from: 0, to: 2 }]);
  assert.deepEqual(nextOccurrence(doc('  ', 1), []), []);
  const two = nextOccurrence(doc('ab ab', 0, 2), []);
  assert.deepEqual(two, [
    { from: 0, to: 2 },
    { from: 3, to: 5 },
  ]);
  assert.equal(nextOccurrence(doc('ab ab', 0), two), two);
  assert.deepEqual(nextOccurrence(doc('ab ab', 0), [{ from: 3, to: 5 }]), two);
});

test('cursors are added at line ends, above and below', () => {
  assert.deepEqual(lineEnds(all('a\nbb')), [
    { from: 1, to: 1 },
    { from: 4, to: 4 },
  ]);
  const below = addCursor(doc('ab\ncd', 1), [], 1);
  assert.deepEqual(below, [
    { from: 1, to: 1 },
    { from: 4, to: 4 },
  ]);
  assert.equal(addCursor(doc('ab\ncd', 4), below, 1), below);
  assert.deepEqual(addCursor(doc('ab\ncd', 4), [], -1), below);
  assert.equal(addCursor(doc('ab\ncd', 1), below, -1), below);
});

test('every cursor writes, erases and moves', () => {
  const many = {
    text: 'a1\nb2',
    ranges: [
      { from: 1, to: 1 },
      { from: 4, to: 4 },
    ],
  };
  assert.equal(typeAll(many, 'x').text, 'ax1\nbx2');
  assert.equal(eraseAll(many, -1).text, '1\n2');
  assert.equal(eraseAll(many, 1).text, 'a\nb');
  assert.equal(eraseAll({ text: 'abc', ranges: [{ from: 0, to: 2 }] }, 1).text, 'c');
  assert.equal(eraseAll({ text: '😀', ranges: [{ from: 2, to: 2 }] }, -1).text, '');
  assert.equal(eraseAll({ text: '😀', ranges: [{ from: 0, to: 0 }] }, 1).text, '');
  assert.deepEqual(
    moveAll(many, 'left').ranges.map((range) => range.from),
    [0, 3],
  );
  assert.deepEqual(
    moveAll(many, 'right').ranges.map((range) => range.from),
    [2, 5],
  );
  assert.deepEqual(
    moveAll(many, 'home').ranges.map((range) => range.from),
    [0, 3],
  );
  assert.deepEqual(
    moveAll(many, 'end').ranges.map((range) => range.from),
    [2, 5],
  );
  // Home goes to the first character that is not a space, and from there to the start of the line, as in one cursor.
  const indented = { text: '  ab', ranges: [{ from: 4, to: 4 }] };
  assert.deepEqual(moveAll(indented, 'home').ranges, [{ from: 2, to: 2 }]);
  assert.deepEqual(moveAll(moveAll(indented, 'home'), 'home').ranges, [{ from: 0, to: 0 }]);
  const selected = { text: 'abcd', ranges: [{ from: 1, to: 3 }] };
  assert.deepEqual([moveAll(selected, 'left').ranges[0]?.from, moveAll(selected, 'right').ranges[0]?.from], [1, 3]);
  assert.deepEqual(
    moveAll(
      {
        text: 'ab',
        ranges: [
          { from: 0, to: 0 },
          { from: 1, to: 1 },
        ],
      },
      'home',
    ).ranges,
    [{ from: 0, to: 0 }],
  );
});
