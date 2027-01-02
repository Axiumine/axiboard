// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';

// A language server's answers as a paired device is told them (lsp/device-help.ts), and its text formatted
// (lsp/device-format.ts).

const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { completionsOf, problemsOf, signatureOf } = require(paths.file('lsp/device-help.js'));
const { formatForDevice } = require(paths.file('lsp/device-format.js'));

const range = (from, to, line = 0) => ({ start: { line, character: from }, end: { line, character: to } });
const labels = (answer) => answer.items.map(({ label }) => label);

test('the suggestions that fit what is typed, those that begin with it first', () => {
  const items = [{ label: 'toCents', sortText: '2' }, { label: 'cart' }, { label: 'aToC', sortText: '1' }, { label: 'toCart', sortText: '1' }, { label: '' }, 7];
  assert.deepEqual(labels(completionsOf(items, 'x.toC', [])), ['toCart', 'toCents', 'aToC']);
  assert.equal(completionsOf(items, 'x.toC', []).from, 2);
  assert.deepEqual(completionsOf(null, 'x', []), { from: 0, items: [], isPartial: false });
  const many = completionsOf({ items: Array.from({ length: 300 }, (_, i) => ({ label: `a${i}` })) }, 'a', []);
  assert.deepEqual([many.items.length, many.isPartial], [200, true]);
  assert.equal(completionsOf({ isIncomplete: true, items: [] }, '', []).isPartial, true);
});

test('a suggestion has what it writes, its places to fill in and what it changes elsewhere', () => {
  const also = [{ range: range(0, 0), newText: 'import x;\n' }];
  const answer = completionsOf(
    [
      { label: 'sum', kind: 3, detail: '/srv/lib/sum.ts', insertTextFormat: 2, textEdit: { range: range(4, 6), newText: 'sum($1)' }, additionalTextEdits: also },
      { label: 'sun', textEdit: { insert: range(4, 6), newText: 'sun' } },
      { label: 'su', textEdit: { range: range(0, 6), newText: 'su' } },
      { label: 'suit', insertText: 'suit()' },
    ],
    'a = su',
    [],
  );
  assert.deepEqual(answer, {
    from: 4,
    items: [{ label: 'suit', text: 'suit()' }, { label: 'sum', text: 'sum($1)', kind: 'function', detail: '(outside the project)', isSnippet: true, also: [{ ...range(0, 0), text: 'import x;\n' }] }, { label: 'sun' }],
    isPartial: false,
  });
  // A path of the computer is no suggestion for a device.
  assert.deepEqual(labels(completionsOf([{ label: '/srv/other/a.ts' }, { label: 'a' }], '', [])), ['a']);
});

test('problems have a place, a weight and words', () => {
  assert.deepEqual(
    problemsOf(
      [
        { range: range(1, 2), severity: 4, message: 'unused' },
        { severity: 9, message: 5 },
      ],
      [],
    ),
    [
      { ...range(1, 2), severity: 'hint', message: 'unused' },
      { ...range(0, 0), severity: 'error', message: '' },
    ],
  );
  assert.deepEqual(problemsOf(undefined, []), []);
});

test('the signature of a call, with the parameter that is being written', () => {
  const first = { label: 'f(a: number, b: string)', documentation: { kind: 'plaintext', value: 'Adds.' }, parameters: [{ label: [2, 11] }, { label: 'b: string' }] };
  assert.deepEqual(signatureOf({ signatures: [first, { label: 'f()' }] }, []), { label: first.label, active: [2, 11], about: 'Adds.', others: 1 });
  assert.deepEqual(signatureOf({ signatures: [first], activeParameter: 1 }, []).active, [13, 22]);
  assert.deepEqual(signatureOf({ signatures: [{ ...first, activeParameter: 5 }], activeSignature: 4 }, []), { label: first.label, about: 'Adds.', others: 0 });
  assert.equal(signatureOf({ signatures: [{ label: 'g(x)', parameters: [{ label: 'y' }] }] }, []).active, undefined);
  assert.equal(signatureOf({ signatures: [{ label: 'g(x)', parameters: [{ label: ['a'] }] }] }, []).active.join(), '0,0');
  // A path taken out moves the places.
  assert.deepEqual(signatureOf({ signatures: [{ label: 'g(x: /srv/lib/a)', parameters: [{ label: [2, 3] }] }] }, []), { label: 'g(x: (outside the project))', others: 0 });
  assert.equal(signatureOf(null, []), null);
});

const at = { text: 'a  =1\nb  =2\n', insertSpaces: true, size: 2 };
const server = (capabilities, answer) => ({
  open: async (_file, _text, ask) => ({
    answer: await ask({
      uri: 'file:///a',
      capabilities,
      request: async (...asked) => {
        server.asked = asked;
        if (answer instanceof Error) throw answer;
        return answer;
      },
    }),
  }),
});
const formatter = (made) => ({
  format: async (request) => {
    formatter.asked = request;
    return made;
  },
});

test('a text is formatted as the editors of the computer do, and comes back with LF', async () => {
  assert.deepEqual(await formatForDevice({ formatter: formatter({ formatted: 'a = 1\r\n', by: 'project' }), lsp: {} }, '/shop/a.ts', at), { ok: true, text: 'a = 1\n' });
  assert.deepEqual(formatter.asked, { filePath: '/shop/a.ts', text: at.text, range: null, indentation: { insertSpaces: true, size: 2 }, eol: '\n' });
  assert.deepEqual(await formatForDevice({ formatter: formatter({ ignored: true, message: 'Ignored by .prettierignore' }), lsp: {} }, '/shop/a.ts', at), { ok: false, error: 'Ignored by .prettierignore' });
});

test('what Prettier does not know goes to the language server, or is left as it is', async () => {
  const unknown = formatter({ unsupported: true });
  const edits = [{ range: range(1, 3), newText: ' ' }];
  const both = { documentFormattingProvider: true, documentRangeFormattingProvider: true };
  assert.deepEqual(await formatForDevice({ formatter: unknown, lsp: server(both, edits) }, '/shop/a.go', at), { ok: true, text: 'a =1\nb  =2\n' });
  await formatForDevice({ formatter: unknown, lsp: server(both, null) }, '/shop/a.go', { ...at, range: { from: 6, to: 9 } });
  assert.deepEqual([server.asked[0], server.asked[1].range], ['textDocument/rangeFormatting', range(0, 3, 1)]);
  const nothing = { ok: false, error: 'Nothing formats this file.' };
  assert.deepEqual(await formatForDevice({ formatter: unknown, lsp: server({}, edits) }, '/shop/a.go', at), nothing);
  assert.deepEqual(await formatForDevice({ formatter: unknown, lsp: server(both, new Error('no')) }, '/shop/a.go', at), nothing);
  const off = { open: async () => ({ unavailable: { unavailable: 'no-server' } }) };
  assert.match((await formatForDevice({ formatter: unknown, lsp: off }, '/shop/a.go', at)).error, /Nothing formats this file\. There is no language server/);
});
