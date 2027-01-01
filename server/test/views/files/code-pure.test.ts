// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rules of suggestions, snippets, hover, signatures, problems and hints, with no screen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextCaret, typedBetween } from '../../../src/views/files/code-caret';
import { accept, documentationOf, matching, merged, serverItems, wordItems, wordStartAt } from '../../../src/views/files/code-completion';
import { hoverOf, signatureOf } from '../../../src/views/files/code-help';
import { declares, hintOf } from '../../../src/views/files/code-hints';
import { problemAt, problemCounts, problemSigns, serverProblems, stepProblem, syntaxProblems, yamlProblems } from '../../../src/views/files/code-problems';
import { expandSnippet } from '../../../src/views/files/code-snippet';
import { pathOfUri, uriOfPath } from '../../../src/views/files/code-uri';
import { themeOf } from '../../../src/ui/theme';

test('a file and its URI, there and back', () => {
  assert.equal(uriOfPath('/w/a b.ts'), 'file:///w/a%20b.ts');
  assert.equal(pathOfUri('file:///w/a%20b.ts'), '/w/a b.ts');
  assert.equal(pathOfUri('jdt://contents/x'), '');
});

test('a snippet puts its text and selects its first field', () => {
  const cases: readonly (readonly [string, string, string])[] = [
    ['log($1)$0', 'log()', ''],
    ['for (const ${2:item} of ${1:list}) {}', 'for (const item of list) {}', 'list'],
    ['${1|let,const|} x', 'let x', 'let'],
    ['${1|never closed', 'never closed', 'never closed'],
    ['a${TM_FILENAME}b${VAR:dflt}c$NAME d', 'abdfltc d', ''],
    ['cost \\$5 $ and \\n ${3}', 'cost $5 $ and \\n ', ''],
    ['${1:out ${2:in}} end', 'out in end', 'out in'],
    ['${1:open', 'open', 'open'],
  ];
  for (const [source, text, selected] of cases) {
    const put = expandSnippet(source);
    assert.equal(put.text, text, source);
    assert.equal(put.text.slice(put.from, put.to), selected, source);
  }
  assert.deepEqual(expandSnippet('ab'), { text: 'ab', from: 2, to: 2 });
  assert.deepEqual(expandSnippet('a$0b'), { text: 'ab', from: 1, to: 1 });
});

test('the words of the file are suggested but for the one being typed', () => {
  assert.equal(wordStartAt('a.foo', 5), 2);
  assert.deepEqual(
    wordItems('alpha beta al', 13).map((item) => item.label),
    ['alpha', 'beta'],
  );
  assert.deepEqual(wordItems('al', 2), []);
});

test("a server's items, whatever their shape, the defaults of the answer and the documentation", () => {
  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 2 } };
  const answer = {
    isIncomplete: true,
    itemDefaults: { editRange: { insert: range }, insertTextFormat: 2 },
    items: [
      { label: 'alpha', kind: 3, documentation: { value: 'First' }, sortText: '1' },
      { label: 'beta', detail: 'const', textEdit: { newText: 'beta!', range }, additionalTextEdits: [{ range, newText: 'x' }, { range: {}, newText: 'y' }, null], insertTextFormat: 1, filterText: 'be' },
      { label: 'gamma', textEditText: 'g', textEdit: 4 },
      { label: 'delta', insertText: 'd', documentation: 'Words' },
      { detail: 'no label' },
      null,
    ],
  };
  const { items, incomplete } = serverItems(answer, 'al', 2);
  assert.equal(incomplete, true);
  assert.deepEqual(
    items.map(({ label, detail, insert, from, snippet, doc }) => ({ label, detail, insert, from, snippet, doc })),
    [
      { label: 'alpha', detail: 'function', insert: 'alpha', from: 0, snippet: true, doc: 'First' },
      { label: 'beta', detail: 'const', insert: 'beta!', from: 0, snippet: false, doc: '' },
      { label: 'gamma', detail: '', insert: 'g', from: 0, snippet: true, doc: '' },
      { label: 'delta', detail: '', insert: 'd', from: 0, snippet: true, doc: 'Words' },
    ],
  );
  assert.equal(items[1]?.extra.length, 1);
  assert.equal(serverItems([{ label: 'one' }], '', 0).items.length, 1);
  assert.deepEqual(serverItems(null, '', 0), { items: [], incomplete: false });
  assert.equal(serverItems([{ label: 'a', textEdit: { newText: 'a', insert: { start: { line: 0, character: 1 } } } }], 'xx', 2).items[0]?.from, 1);
  assert.equal(serverItems([{ label: 'a', textEdit: { range: {} } }], 'x.y', 3).items[0]?.from, 2);
  assert.equal(documentationOf(3), '');
});

test('what matches comes first by its start, then by its letters, and a word the server knows is not twice', () => {
  const words = wordItems('abc xaybz other abc2 ', 21);
  const server = serverItems([{ label: 'abc2', sortText: '0' }], '', 0).items;
  const all = merged(server, words);
  assert.equal(all.filter((item) => item.label === 'abc2').length, 1);
  const names = matching(
    all.map((item) => ({ ...item, from: 0 })),
    'ab',
    2,
  ).map((item) => item.label);
  assert.deepEqual(names, ['abc2', 'abc', 'xaybz']);
  const [first] = all;
  assert.ok(first);
  assert.deepEqual(matching([{ ...first, from: 5 }], 'ab', 2), []);
  // Of one rank and one sort text, by their labels.
  const alike = (label: string): typeof first => ({ ...first, label, filter: label, sort: '1', from: 0 });
  assert.deepEqual(
    matching([alike('abd'), alike('abc')], 'ab', 2).map((item) => item.label),
    ['abc', 'abd'],
  );
});

test('taking an item replaces what is typed, with what comes with it above', () => {
  const [item] = serverItems(
    [
      {
        label: 'join',
        insertText: 'join($1)',
        insertTextFormat: 2,
        additionalTextEdits: [
          { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, newText: 'use\n' },
          { range: { start: { line: 5, character: 0 }, end: { line: 5, character: 1 } }, newText: 'late' },
        ],
      },
    ],
    'x\njo',
    4,
  ).items;
  assert.ok(item);
  const done = accept('x\njo', 4, item);
  assert.equal(done.text, 'use\nx\njoin()');
  assert.equal(done.from, 'use\nx\njoin('.length);
  assert.equal(done.to, done.from);
});

test('a hover says its parts, with their code fenced', () => {
  assert.equal(hoverOf({ contents: 'plain' }), 'plain');
  assert.equal(hoverOf({ contents: [{ language: 'ts', value: 'const a' }, { kind: 'markdown', value: 'Doc' }, 4, { value: 1 }] }), '```ts\nconst a\n```\n\nDoc');
  assert.equal(hoverOf(null), '');
});

test('the signature in front, and its parameter being written', () => {
  const answer = { activeSignature: 1, activeParameter: 1, signatures: [{ label: 'f()' }, { label: 'g(a, b)', documentation: 'Does', parameters: [{ label: 'a' }, { label: [5, 6] }] }] };
  assert.deepEqual(signatureOf(answer, null), { label: 'g(a, b)', from: 5, to: 6, doc: 'Does', index: 2, count: 2 });
  assert.deepEqual(signatureOf(answer, 0), { label: 'f()', from: 0, to: 0, doc: '', index: 1, count: 2 });
  assert.equal(signatureOf({ signatures: [{ label: 'g(a)', activeParameter: 0, parameters: [{ label: 'a' }] }] }, 7)?.from, 2);
  assert.equal(signatureOf({ signatures: [{ label: 'g(a)', parameters: [{ label: 'zz' }] }] }, null)?.to, 0);
  assert.equal(signatureOf({ signatures: [{ label: 'g(a)', parameters: [null] }] }, null)?.to, 0);
  assert.equal(signatureOf({ signatures: [] }, null), null);
  assert.equal(signatureOf({ signatures: [{}] }, null), null);
  assert.equal(signatureOf(null, null), null);
});

const at = (line: number, character: number) => ({ start: { line, character }, end: { line, character } });

test("the server's problems are in order, counted, signed and gone through", () => {
  const problems = serverProblems([{ range: at(3, 0), message: 'later', severity: 2, source: 'ts' }, { range: at(1, 4), message: 'first' }, { range: at(1, 0), message: 'note', severity: 3 }, { range: at(2, 0), message: 'hint', severity: 4 }, { range: {}, message: 'no place' }, { range: at(0, 0) }, null]);
  assert.deepEqual(
    problems.map((one) => one.message),
    ['note', 'first', 'hint', 'later'],
  );
  assert.equal(problemCounts(problems), '1 error, 1 warning, 2 notes');
  assert.equal(problemCounts([]), '');
  assert.equal(problemCounts([...problems, ...problems]), '2 errors, 2 warnings, 4 notes');
  assert.equal(problemAt(problems, 1)?.message, 'first');
  assert.equal(problemAt(problems, 9), null);
  assert.equal(stepProblem(problems, { line: 1, character: 0 }, 1)?.message, 'first');
  assert.equal(stepProblem(problems, { line: 3, character: 0 }, 1)?.message, 'note');
  assert.equal(stepProblem(problems, { line: 1, character: 0 }, -1)?.message, 'later');
  assert.equal(stepProblem([], { line: 0, character: 0 }, 1), null);
  const signs = problemSigns(new Map([[1, { before: '+' }]]), problems, themeOf('axiboard'));
  assert.equal(signs.get(1)?.before, '+');
  assert.deepEqual(
    [1, 2, 3].map((line) => signs.get(line)?.after),
    ['E', 'H', 'W'],
  );
});

test('the syntax of JSON, YAML and dotenv files, and of no other', () => {
  assert.equal(syntaxProblems('/w/a.json', '{"a":1 "b":2}')[0]?.message, 'Comma expected');
  assert.deepEqual(syntaxProblems('/w/tsconfig.json', '{} // fine'), []);
  assert.deepEqual(syntaxProblems('/w/a.yaml', 'a: !Ref x\nb: 1\nb: 2\n'), []);
  assert.deepEqual(syntaxProblems('/w/a.yml', 'a: [1,\n')[0], { line: 0, character: 5, severity: 'error', message: 'YAML syntax error', source: 'YAML' });
  assert.equal(syntaxProblems('/w/a.yml', 'key: value: bad\nb: 1\n')[0]?.character, 10);
  assert.equal(syntaxProblems('/w/.env', 'X="open')[0]?.source, 'Env');
  assert.deepEqual(syntaxProblems('/w/a.ts', '{'), []);
  assert.deepEqual(syntaxProblems('/w/a.json', `{${' '.repeat(1024 * 1024)}`), []);
  const broken = (): never => {
    throw new Error('deep');
  };
  assert.equal(yamlProblems('', broken)[0]?.from, 0);
});

test('a symbol is declared on a line that names it as a word', () => {
  assert.equal(declares('function run() {}', 'run'), true);
  assert.equal(declares('rerun(); running', 'run'), false);
  assert.equal(hintOf({ name: 'a', line: 1, users: 2, implementers: 1 }), 'used by 2 · implemented by 1');
  assert.equal(hintOf({ name: 'a', line: 1, users: 0, implementers: 0 }), '');
});

test('what was just typed is one character before the cursor', () => {
  assert.equal(typedBetween('ac', 'abc', 2), 'b');
  assert.equal(typedBetween('ac', 'abbc', 2), '');
  assert.equal(typedBetween('ac', 'xac', 0), '');
  assert.equal(typedBetween('', 'ab', 2), 'b');
  assert.equal(typedBetween('a', 'a\n', 2), '');
  assert.equal(typedBetween('', 'pasted text', 11), '');
  const was = { text: 'a', cursor: 1, typed: 'a' };
  assert.equal(nextCaret(was, 'a', 1), was);
  assert.deepEqual(nextCaret(was, 'a', 0), { text: 'a', cursor: 0, typed: '' });
  assert.deepEqual(nextCaret(was, 'ab', 2), { text: 'ab', cursor: 2, typed: 'b' });
});
