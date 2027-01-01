// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a block of the conversation offers, by what it is made of.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChatItem } from '@axiboard/shared/chat/transcript';
import { blockActions, codeBlocks, filesNamed, unifiedDiff, type BlockTools } from '../../src/views/sessions/chat-actions';
import type { Block } from '../../src/views/sessions/chat-model';
import { createFakeLink, type FakeLinkOptions } from '../support/fake-link';
import { fakeDialogs, fakeNavigation } from './support/fakes';

const tool = (name: string, input: unknown, more: object = {}): ChatItem => ({ kind: 'tool', id: 't', name, summary: '', input, ...more });

function tools(options: FakeLinkOptions = {}) {
  const used: unknown[] = [];
  const made: BlockTools = { link: createFakeLink({}, options), dialogs: fakeDialogs(), navigation: fakeNavigation(), sessionId: 's1', copy: (text) => used.push(text), show: (over) => used.push(over), unfold: (key) => used.push(key), opened: new Set() };
  return { made, used };
}

const ids = (block: Partial<Block>, options: FakeLinkOptions = {}): string[] => blockActions({ key: 'k', tone: 'text', text: '', ...block }, tools(options).made).map(({ id }) => id);

const source = (more: object) => ({ title: 'T', source: 'root = Card()', id: null, error: null, running: false, ...more });

test('code blocks are read, one left open too', () => {
  assert.deepEqual(codeBlocks('a\n```js\nx\n```\n~~~\ny'), [
    { language: 'js', code: 'x' },
    { language: '', code: 'y' },
  ]);
});

test('each code block of a message has its own copy, with its language when it names one', async () => {
  const { made, used } = tools();
  const items: ChatItem[] = [{ kind: 'assistant', id: 'a', text: '```js\nx\n```\n```\ny\n```' }];
  const copies = blockActions({ key: 'k', tone: 'text', text: '', items }, made).filter((action) => action.id.startsWith('code-'));
  assert.deepEqual(
    copies.map((action) => action.title),
    ['Copy code block 1 (js)', 'Copy code block 2'],
  );
  for (const copy of copies) await copy.run();
  assert.deepEqual(used, ['x', 'y']);
});

test('the files of a tool and of a message, not folders', () => {
  assert.deepEqual(filesNamed([tool('Read', { file_path: '/w/a.ts' }), tool('LS', { path: '/w/' }), tool('Bash', { command: 'ls' }), { kind: 'assistant', id: 'a', text: 'see `src/b.ts` and /w/a.ts' }]), ['/w/a.ts', 'src/b.ts']);
});

test('a change as git writes one', () => {
  const diff = unifiedDiff('a.ts', [
    { sign: '-', text: 'one' },
    { sign: '+', text: 'two' },
    { sign: '+', text: 'three' },
  ]);
  assert.match(diff, /^diff --git a\/a\.ts b\/a\.ts\n/);
  assert.match(diff, /@@ -1,1 \+1,2 @@\n-one\n\+two\n\+three\n$/);
});

test('what a block offers', () => {
  assert.deepEqual(ids({}), ['copy', 'ask']);
  assert.deepEqual(ids({}, { missing: ['get-agents'] }), ['copy']);
  assert.deepEqual(ids({ items: [{ kind: 'user', id: 'u', text: 'hi' }] }), ['copy', 'ask']);
  assert.deepEqual(ids({ items: [tool('Write', {})] }), ['copy', 'details', 'ask']);
  assert.deepEqual(ids({ items: [tool('ExitPlanMode', { plan: '# P' })] }), ['copy', 'details', 'plan-read', 'plan-copy', 'ask']);
  assert.deepEqual(ids({ items: [tool('ExitPlanMode', { planFilePath: '/w/p.md' })] }), ['copy', 'details', 'plan-file', 'ask']);
  assert.deepEqual(ids({ ui: source({ running: true }) }), ['copy', 'ask']);
  assert.deepEqual(ids({ ui: source({ error: 'no' }), items: [tool('show_ui', {})] }), ['copy', 'ui-source', 'ask']);
  assert.deepEqual(ids({ ui: source({}) }), ['copy', 'ui', 'ui-source', 'ask']);
});

test('of several tools each change says which it is of, and opens its own', async () => {
  const { made, used } = tools();
  const edit = (id: string, file: string) => tool('Edit', { file_path: file, old_string: 'a', new_string: 'b' }, { id, summary: file });
  const actions = blockActions({ key: 'k', tone: 'text', text: '', items: [edit('1', '/w/a'), edit('2', '/w/b')] }, made).filter((action) => action.id.startsWith('diff'));
  assert.deepEqual(
    actions.map(({ id, title }) => [id, title]),
    [
      ['diff-0', 'View the change: Edit /w/a'],
      ['diff-1', 'View the change: Edit /w/b'],
    ],
  );
  await actions.at(-1)?.run();
  assert.ok(used.some((one) => typeof one === 'object' && one !== null && 'path' in one && one.path === '/w/b'));
});

test('a change with no file of its own is still read, and each action does its part', async () => {
  const { made, used } = tools();
  const patch = tool('apply_patch', '*** Begin Patch\n+new\n*** End Patch');
  const shots = tool('Bash', {}, { images: [{ uri: 'data:image/png;base64,AA==', mediaType: 'image/png' }], result: 'x' });
  const block: Block = { key: 'k', tone: 'text', text: '', items: [patch, shots] };
  const actions = blockActions(block, { ...made, opened: new Set(['k']) });
  assert.equal(actions.find((action) => action.id === 'details')?.title, 'Fold it');
  assert.equal(actions.find((action) => action.id === 'images')?.title, 'View the image');
  for (const action of actions) await action.run();
  assert.ok(used.some((one) => typeof one === 'object' && one !== null && 'path' in one && one.path === 'change'));
  assert.ok(used.includes('k'));
});
