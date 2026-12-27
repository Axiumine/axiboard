// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// .env files: which names are one, the colours of their legacy mode and the diagnostics of their text.
import { describe, expect, test } from 'vitest';
import { StringStream } from '@codemirror/language';
import { must } from '../../../testing/must';
import { ENV_FILE, envDiagnostics, envMode } from './env';

/** The tokens of a text, as [text, style] per token, line by line, through the mode's own state. */
function tokens(text: string): [string, string | null][][] {
  const state = must(envMode.startState)(2);
  return text.split('\n').map((line) => {
    const stream = new StringStream(line, 4, 2);
    const out: [string, string | null][] = [];
    while (!stream.eol()) {
      stream.start = stream.pos;
      const style = envMode.token(stream, state);
      out.push([stream.current(), style]);
    }
    return out;
  });
}

const problems = (text: string) => envDiagnostics(text).map((d) => [d.severity, d.message, text.slice(d.from, d.to)]);

describe('which files are .env files', () => {
  test('are .env and the .env.<name> files, not the ones a language owns', () => {
    for (const name of ['.env', '.ENV', '.env.local', '.env.production.local', '.env.test-1']) expect(ENV_FILE.test(name), name).toBe(true);
    for (const name of ['.env.sh', '.env.json', '.env.YAML', '.env.ts', 'env', 'a.env', '.envrc', '.env.']) expect(ENV_FILE.test(name), name).toBe(false);
  });
});

describe('the colours', () => {
  test('mark comments, the export keyword, names, the equals sign and plain values', () => {
    expect(tokens('# a comment')).toEqual([[['# a comment', 'comment']]]);
    expect(tokens('export KEY=value')).toEqual([
      [
        ['export', 'keyword'],
        [' ', null],
        ['KEY', 'def'],
        ['=', 'operator'],
        ['value', 'string'],
      ],
    ]);
    expect(tokens('  A.b-c = x y')).toEqual([
      [
        ['  ', null],
        ['A.b-c', 'def'],
        [' ', null],
        ['=', 'operator'],
        [' ', null],
        ['x y', 'string'],
      ],
    ]);
  });

  test('mark a name with no value, a stray equals sign and what is not a line of a .env file', () => {
    expect(tokens('LONELY  ')).toEqual([[['LONELY  ', 'def']]]);
    expect(tokens('=1')).toEqual([
      [
        ['=', 'operator'],
        ['1', 'string'],
      ],
    ]);
    expect(tokens('1bad stuff')).toEqual([[['1bad stuff', 'invalid']]]);
    expect(tokens('export')).toEqual([[['export', 'def']]]);
  });

  test('mark ${…} and $NAME in a value, and keep a lone $ as text', () => {
    expect(tokens('K=a${X}b$Y')).toEqual([
      [
        ['K', 'def'],
        ['=', 'operator'],
        ['a', 'string'],
        ['${X}', 'variable-2'],
        ['b', 'string'],
        ['$Y', 'variable-2'],
      ],
    ]);
    expect(tokens('K=${open')).toEqual([
      [
        ['K', 'def'],
        ['=', 'operator'],
        ['${open', 'variable-2'],
      ],
    ]);
    expect(tokens('K=$')).toEqual([
      [
        ['K', 'def'],
        ['=', 'operator'],
        ['$', 'string'],
      ],
    ]);
  });

  test('end a plain value at a comment, and do not start one inside a word', () => {
    expect(tokens('K=v # note')).toEqual([
      [
        ['K', 'def'],
        ['=', 'operator'],
        ['v', 'string'],
        [' ', null],
        ['# note', 'comment'],
      ],
    ]);
    expect(tokens('K=a#b')).toEqual([
      [
        ['K', 'def'],
        ['=', 'operator'],
        ['a#b', 'string'],
      ],
    ]);
    expect(tokens('K= # c')).toEqual([
      [
        ['K', 'def'],
        ['=', 'operator'],
        [' ', null],
        ['# c', 'comment'],
      ],
    ]);
  });

  test('read a double-quoted value with its escapes and variables, then only a comment may follow', () => {
    expect(tokens('K="a\\n$X ${Y} b" # c')).toEqual([
      [
        ['K', 'def'],
        ['=', 'operator'],
        ['"a', 'string'],
        ['\\n', 'string-2'],
        ['$X', 'variable-2'],
        [' ', 'string'],
        ['${Y}', 'variable-2'],
        [' b"', 'string'],
        [' ', null],
        ['# c', 'comment'],
      ],
    ]);
    expect(tokens('K="v" junk')).toEqual([
      [
        ['K', 'def'],
        ['=', 'operator'],
        ['"v"', 'string'],
        [' ', null],
        ['junk', 'invalid'],
      ],
    ]);
  });

  test('read single quotes and backticks literally', () => {
    expect(tokens("K='a $X \\n'")).toEqual([
      [
        ['K', 'def'],
        ['=', 'operator'],
        ["'a $X \\n'", 'string'],
      ],
    ]);
    expect(tokens('K=`a $X`')).toEqual([
      [
        ['K', 'def'],
        ['=', 'operator'],
        ['`a $X`', 'string'],
      ],
    ]);
  });

  test('follow a quoted value over lines, and start the next line afresh once it closes', () => {
    expect(tokens('K="one\ntwo"\nL=3')).toEqual([
      [
        ['K', 'def'],
        ['=', 'operator'],
        ['"one', 'string'],
      ],
      [['two"', 'string']],
      [
        ['L', 'def'],
        ['=', 'operator'],
        ['3', 'string'],
      ],
    ]);
  });

  test('is a legacy mode with the line comment of dotenv', () => {
    expect(envMode.name).toBe('env');
    expect(envMode.languageData).toEqual({ commentTokens: { line: '#' } });
  });
});

describe('the diagnostics', () => {
  test('are none for a clean file, with comments, blanks, exports and every quote', () => {
    const clean = ['# c', '', 'A=1', 'export B=2', "C='x $y'", 'D="a ${B} b" # note', 'E=`t`', 'F=', 'G=   ', 'H=${A:-d}', '  I = 1'].join('\n');
    expect(problems(clean)).toEqual([]);
    expect(problems('')).toEqual([]);
  });

  test('warn about a name set twice and a name without a value', () => {
    expect(problems('A=1\nB=2\nA=3')).toEqual([['warning', 'A is already set on line 1', 'A']]);
    expect(problems('LONELY')).toEqual([['warning', 'LONELY has no value: write LONELY= for an empty one', 'LONELY']]);
    expect(problems('export LONELY  ')).toEqual([['warning', 'LONELY has no value: write LONELY= for an empty one', 'LONELY']]);
  });

  test('count the lines of a name set twice after a quoted value over lines and with Windows line ends', () => {
    expect(problems('A="x\r\ny"\r\nB=1\r\nB=2\r\n')).toEqual([['warning', 'B is already set on line 3', 'B']]);
  });

  test('report a line that is not KEY=value, with its trailing blanks left out', () => {
    expect(problems('BAD KEY=1')).toEqual([['error', 'Expected KEY=value', 'BAD KEY=1']]);
    expect(problems('1x')).toEqual([['error', 'Expected KEY=value', '1x']]);
    expect(problems('what is this  \t')).toEqual([['error', 'Expected KEY=value', 'what is this']]);
  });

  test('report a missing or invalid name before the equals sign', () => {
    expect(problems('=x')).toEqual([['error', 'Missing variable name before =', '=']]);
    expect(problems('export =x')).toEqual([]);
    expect(problems('1A=x')).toEqual([['error', '"1A" is not a valid variable name', '1A']]);
  });

  test('report a quote that never closes: the rest of the file is the value', () => {
    expect(problems('A="never\nB=1')).toEqual([['error', 'Unterminated double quote: the value never closes', '"never']]);
    expect(problems("A='x")).toEqual([['error', 'Unterminated single quote: the value never closes', "'x"]]);
    expect(problems('A=`x')).toEqual([['error', 'Unterminated backtick: the value never closes', '`x']]);
    expect(problems('A="x\\"')).toEqual([['error', 'Unterminated double quote: the value never closes', '"x\\"']]);
  });

  test('report text after a closing quote, but not a comment', () => {
    expect(problems('A="x" junk  ')).toEqual([['error', 'Unexpected text after the closing quote', 'junk']]);
    expect(problems('A="x"junk\r\nB=2')).toEqual([['error', 'Unexpected text after the closing quote', 'junk']]);
    expect(problems("A='x'   # fine")).toEqual([]);
    expect(problems('A="x"')).toEqual([]);
    expect(problems('A="a\\"b" # fine')).toEqual([]);
  });

  test('report a ${ that never closes in a plain or double-quoted value, not in single quotes or a comment', () => {
    expect(problems('A=${X')).toEqual([['error', 'Unclosed ${', '${X']]);
    expect(problems('A=ok ${X # c')).toEqual([['error', 'Unclosed ${', '${X']]);
    expect(problems('A="a ${X b"')).toEqual([['error', 'Unclosed ${', '${X b"'.slice(0, 5)]]);
    expect(problems('A=${X} ${Y')).toEqual([['error', 'Unclosed ${', '${Y']]);
    expect(problems("A='${X'")).toEqual([]);
    expect(problems('A=ok # ${X')).toEqual([]);
    expect(problems('A=${X}')).toEqual([]);
  });

  test('are sorted by position', () => {
    const found = envDiagnostics('B=${X\nA\n=1');
    expect(found.map((d) => d.from)).toEqual([...found.map((d) => d.from)].sort((a, b) => a - b));
    expect(found.map((d) => d.source)).toEqual(['Env', 'Env', 'Env']);
    expect(found).toHaveLength(3);
  });
});
