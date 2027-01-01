// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The links of a terminal: those a program names in its output, those found in a line, and the files they lead to.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isList } from '@axiboard/shared/is-record';
import { linksIn, trimmed } from '../../src/views/terminal/link-model';
import { contextOf, targetsOf } from '../../src/views/terminal/link-targets';
import { createOutputMarks, MOST_COPIED } from '../../src/views/terminal/output-marks';
import type { Line } from '../../src/views/terminal/scrollback';
import { createFakeLink } from '../support/fake-link';

const line = (text: string): Line => ({ row: 0, parts: [text], text });
const named = (uri: string, label: string): string => `\u001b]8;;${uri}\u0007${label}\u001b]8;;\u0007`;
const found = (text: string, links: Parameters<typeof linksIn>[1] = []) => linksIn(line(text), links).map(({ kind, uri, text: shown }) => [kind, uri, shown]);

test('the links a program names, with either end, colours in the words, and cut anywhere', () => {
  const marks = createOutputMarks();
  const all = `a ${named('file:///w/a.ts#L3', '\u001b[1mthe file\u001b[0m')} b \u001b]8;id=1;https://a.example/\u001b\\site\u001b]8;;\u001b\\ c`;
  for (const piece of all) marks.write(piece);
  assert.deepEqual(marks.links(), [
    { uri: 'file:///w/a.ts#L3', label: 'the file' },
    { uri: 'https://a.example/', label: 'site' },
  ]);
  // Written again, it is the newest; with no words it is none; one opened over another closes it.
  marks.write(`${named('file:///w/a.ts#L3', 'the file')}${named('https://b.example/', ' ')}`);
  marks.write('\u001b]8;;https://c.example/\u0007one\u001b]8;;https://d.example/\u0007two\u001b]8;;\u0007');
  assert.deepEqual(
    marks.links().map((link) => link.label),
    ['site', 'the file', 'one', 'two'],
  );
  marks.replay(named('https://e.example/', 'anew'));
  assert.deepEqual(marks.links(), [{ uri: 'https://e.example/', label: 'anew' }]);
});

test('the folder a program says it is in, and other sequences left alone', () => {
  const marks = createOutputMarks();
  assert.equal(marks.folder(), null);
  marks.write('\u001b]7;file:///work/app\u0007\u001b]0;a title\u0007text');
  assert.equal(marks.folder(), '/work/app');
  marks.write('\u001b]7;not a url\u0007');
  assert.equal(marks.folder(), '/work/app');
  // A shell names its computer too; a folder with a control character, a bad escape or another kind of address is none.
  marks.write('\u001b]7;file://computer/work/a%20b\u0007');
  assert.equal(marks.folder(), '/work/a b');
  marks.write('\u001b]7;file:///a%07b\u0007\u001b]7;file:///%zz\u0007\u001b]7;https://a.example/x\u0007');
  assert.equal(marks.folder(), '/work/a b');
});

test('an escape that ends no sequence breaks it off, and what follows is read', () => {
  const marks = createOutputMarks();
  marks.write(`\u001b]0;half\u001b[31m${named('https://a.example/', 'site')}`);
  assert.deepEqual(marks.links(), [{ uri: 'https://a.example/', label: 'site' }]);
});

test('what is too long is no link, and only the newest are kept', () => {
  const marks = createOutputMarks();
  marks.write(`\u001b]8;;${'x'.repeat(5000)}`);
  marks.write(named('https://a.example/', 'after'));
  assert.deepEqual(marks.links(), [{ uri: 'https://a.example/', label: 'after' }]);
  marks.write(`\u001b]8;;https://long.example/\u0007${'w'.repeat(5000)}`);
  marks.write('more\u001b]8;;\u0007');
  assert.equal(marks.links().at(-1)?.label.length, 5000);
  for (let at = 0; at < 600; at += 1) marks.write(named(`https://n.example/${at}`, 'n'));
  assert.deepEqual([marks.links().length, marks.links().at(-1)?.uri], [500, 'https://n.example/599']);
});

test('an address loses the punctuation around it and keeps its own brackets', () => {
  assert.deepEqual(['https://a.example/x).', 'https://a.example/w_(x)', 'https://a.example/]}!', 'https://a.example/'].map(trimmed), ['https://a.example/x', 'https://a.example/w_(x)', 'https://a.example/', 'https://a.example/']);
});

test('names of the program first, then addresses, shown interfaces and files', () => {
  assert.deepEqual(found('see (https://a.example/x). and src/app.ts:12:3'), [
    ['web', 'https://a.example/x', 'https://a.example/x'],
    ['file', 'src/app.ts:12:3', 'src/app.ts:12:3'],
  ]);
  assert.deepEqual(found('Shown to the user in Axiboard: axiboard-ui://AbCdE12345 (Chart)'), [['interface', 'axiboard-ui://AbCdE12345', 'axiboard-ui://AbCdE12345']]);
  const links = [
    { uri: 'file:///w/old.ts', label: 'app.ts' },
    { uri: 'file:///w/app.ts', label: 'app.ts' },
    { uri: 'axiboard-ui://AbCdE12345', label: 'chart' },
    { uri: 'https://a.example/', label: 'docs' },
  ];
  assert.deepEqual(found('app.ts chart docs app.ts', links), [
    ['file', 'file:///w/app.ts', 'app.ts'],
    ['interface', 'axiboard-ui://AbCdE12345', 'chart'],
    ['web', 'https://a.example/', 'docs'],
    ['file', 'file:///w/app.ts', 'app.ts'],
  ]);
});

test('files are read from the folders of the session and its project, and what is no file is no link', async () => {
  const link = createFakeLink(
    {
      'get-projects': [{ folder: '-w', projectPath: '/w', sessions: [{ sessionId: 's', projectPath: '/w/tree', projectId: 'p' }] }],
      'get-project-tree': { projects: [{ id: 'p', root: '/w', folders: [{ path: '/lib' }] }] },
    },
    { computer: { 'resolve-terminal-files': [{ filePath: '/w/a.ts', line: 2 }, { choices: [{ filePath: '/w/b.ts' }, { filePath: '/lib/b.ts' }] }, null] } },
  );
  const context = await contextOf(link, 's', null);
  assert.deepEqual(context, { cwd: '/w/tree', projectRoot: '/w', folders: ['/lib'] });
  assert.deepEqual(await contextOf(link, 'gone', '/said'), { cwd: '/said', projectRoot: null, folders: [] });
  assert.deepEqual(await contextOf(link, 'gone', null), { cwd: null, projectRoot: null, folders: [] });
  const hits = linksIn(line('a.ts:2 b.ts c.ts d.ts https://a.example/'), []);
  const shown = await targetsOf(link, hits, context);
  assert.deepEqual(
    shown.map(({ hit, files }) => [hit.uri, files.length]),
    [
      ['a.ts:2', 1],
      ['b.ts', 2],
      ['https://a.example/', 0],
    ],
  );
  assert.deepEqual(link.callsOf('resolve-terminal-files'), [[['a.ts:2', 'b.ts', 'c.ts', 'd.ts'], { ...context }]]);
});

test('more files than one call takes are asked in pieces', async () => {
  const link = createFakeLink({}, { computer: { 'resolve-terminal-files': null } });
  const hits = Array.from({ length: 40 }, (_one, at) => linksIn(line(`f${at}.ts`), [])).flat();
  assert.deepEqual(await targetsOf(link, hits, { cwd: null, projectRoot: null, folders: [] }), []);
  assert.deepEqual(
    link.callsOf('resolve-terminal-files').map(([asked]) => (isList(asked) ? asked.length : 0)),
    [32, 8],
  );
});

const encoded = (text: string): string => Buffer.from(text).toString('base64');

test('a copy is taken however it is cut, and only as it is written', () => {
  const copied: string[] = [];
  const marks = createOutputMarks((text) => copied.push(text));
  const long = 'tide '.repeat(3000);
  const copy = `a \u001b]52;c;${encoded(long)}\u001b\\ b`;
  // Cut inside its start, in the middle, and between the two characters of its end.
  for (const piece of [copy.slice(0, 4), copy.slice(4, 5000), copy.slice(5000, 9000), copy.slice(9000, -3), copy.slice(-3, -2), copy.slice(-2)]) marks.write(piece);
  assert.deepEqual(copied, [long]);
  // What was written before is not copied again.
  marks.replay(`\u001b]52;c;${encoded('old')}\u0007`);
  assert.deepEqual(copied, [long]);
});

test('a question, what is not base64 and what is too long are no copy', () => {
  const copied: string[] = [];
  const marks = createOutputMarks((text) => copied.push(text));
  marks.write('\u001b]52;c;?\u0007\u001b]52;c;\u0007\u001b]52;c;@@@\u0007');
  marks.write(`\u001b]52;${'A'.repeat(MOST_COPIED + 1)}\u0007`);
  // One that never ends is let go, and what follows is read again.
  marks.write(`\u001b]52;c;${'A'.repeat(MOST_COPIED)}`);
  marks.write('AAAA');
  marks.write(`\u001b]52;c;${encoded('next')}\u0007`);
  assert.deepEqual(copied, ['next']);
});
