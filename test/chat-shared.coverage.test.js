// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/chat (transcript, tool-details, file-refs, chat-groups), from source:
// the helpers and odd inputs the chat-model tests do not reach.
const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanText, stripAnsi, isCompactSummary, Transcript } = require('../shared/src/chat/transcript.ts');
const { inputObject, diffLines, commandOf } = require('../shared/src/chat/tool-details.ts');
const { looksLikePath, localLinkPath, planOf } = require('../shared/src/chat/file-refs.ts');
const { withSeparators } = require('../shared/src/chat/chat-groups.ts');
const { promptsOf } = require('../shared/src/chat/prompts.ts');

test('stripAnsi drops colour codes and keeps the text', () => {
  assert.equal(stripAnsi('\u001b[31mred\u001b[0m and plain'), 'red and plain');
  assert.equal(stripAnsi('plain'), 'plain');
});

test('the tags in the code of a message are its own: generics, JSX, HTML', () => {
  const code = 'Use `Map<K, V>`:\n\n```ts\nload<T>(url): Promise<T | null>\n```\n';
  assert.equal(cleanText(`<command-args>${code}</command-args> <b>now</b>`), `${code} now`);
  assert.equal(cleanText('````md\n```html\n<b>a</b>\n```\n````'), '````md\n```html\n<b>a</b>\n```\n````');
  assert.equal(cleanText('<b>x</b> ```\n<i>not closed'), 'x ```\n<i>not closed');
  assert.equal(cleanText('a lone ` and <b>bold</b>'), 'a lone ` and bold');
  // What no ">" ends is no tag, and stays; what comes before the last ">" is read as ever.
  assert.equal(cleanText('<b>x</b> <a href="y" and no more'), 'x <a href="y" and no more');
  assert.equal(cleanText('<a href="y" <br/> z'), 'z');
  assert.equal(cleanText('no tag <a '), 'no tag <a');
  // Read once, however many tags are left open.
  const open = '<a '.repeat(200_000);
  assert.equal(cleanText(open), open.trim());
});

test('a compaction summary is a user entry marked so, or one that starts with the known sentence', () => {
  assert.equal(isCompactSummary({ type: 'user', isCompactSummary: true }, 'anything'), true);
  assert.equal(isCompactSummary({ type: 'user' }, 'This session is being continued from a previous conversation that ran out'), true);
  assert.equal(isCompactSummary({ type: 'user' }, 'Hello'), false);
  assert.equal(isCompactSummary({ type: 'assistant', isCompactSummary: true }, 'x'), false);
  assert.equal(isCompactSummary(undefined, 'This session is being continued from a previous conversation'), false);
});

test('a transcript turns a compaction summary entry into a compact item', () => {
  const t = new Transcript();
  const changed = t.addEntry({
    type: 'user',
    uuid: 'c1',
    isCompactSummary: true,
    message: { role: 'user', content: [{ type: 'text', text: 'Summary of the work so far' }] },
  });
  assert.equal(changed, true);
  assert.deepEqual(
    t.items.map((item) => [item.kind, item.text]),
    [['compact', 'Summary of the work so far']],
  );
});

test('a notebook edit shows its new source as added lines, from an object or from JSON text', () => {
  const expected = {
    lines: [
      { sign: '+', text: 'a = 1' },
      { sign: '+', text: 'b = 2' },
    ],
    more: 0,
  };
  assert.deepEqual(diffLines('NotebookEdit', { new_source: 'a = 1\nb = 2\n' }), expected);
  assert.deepEqual(diffLines('NotebookEdit', JSON.stringify({ new_source: 'a = 1\nb = 2' })), expected);
  assert.deepEqual(diffLines('NotebookEdit', 'not json'), { lines: [], more: 0 });
});

test('the command of a shell tool comes from command, cmd or the script of bash -lc', () => {
  assert.equal(commandOf({ command: 'ls -la' }), 'ls -la');
  assert.equal(commandOf(JSON.stringify({ cmd: ['bash', '-lc', 'echo hi'] })), 'echo hi');
  assert.equal(commandOf({ cmd: ['git', 'status'] }), 'git status');
  assert.equal(commandOf({ command: 5 }), '');
  assert.equal(commandOf(null), '');
});

const textEntry = (type, uuid, text, timestamp) => ({ type, uuid, timestamp, message: { content: text } });
const blockEntry = (uuid, ...content) => ({ type: 'assistant', uuid, message: { content } });

test('an entry without content, or with only what Claude Code adds for itself, shows nothing', () => {
  const t = new Transcript();
  const before = t.items;
  const after = t.add([{ type: 'user', uuid: 'u1' }, textEntry('user', 'u2', '<system-reminder>x</system-reminder>')]);
  assert.equal(after, before);
  assert.deepEqual(after, []);
  // Nor the output of a command that is not there.
  assert.deepEqual(t.add([textEntry('user', 'u3', '<local-command-stdout>done</local-command-stdout>')]), []);
});

test('an image whose media type is missing or not an image one is shown as JPEG', () => {
  const image = (media_type) => ({ type: 'image', source: { type: 'base64', data: 'AAAA', media_type } });
  const [item] = new Transcript().add([blockEntry('a1', image(undefined), image('text/html'), image('image/png'))]);
  assert.deepEqual(
    item.images.map((i) => i.uri),
    ['data:image/jpeg;base64,AAAA', 'data:image/jpeg;base64,AAAA', 'data:image/png;base64,AAAA'],
  );
});

test('a thinking block without text and a tool call without id or name', () => {
  const t = new Transcript({ thinking: true });
  const items = t.add([blockEntry('a1', { type: 'thinking' }, { type: 'tool_use', input: {} })]);
  assert.deepEqual(
    items.map((i) => [i.kind, i.id, i.name, i.summary]),
    [['tool', 'a1:1', 'Tool', '']],
  );
});

test('a side question without a text question or an id is left out', () => {
  const t = new Transcript();
  t.add([textEntry('user', 'u1', 'hi', '2026-01-01T10:00:00Z')]);
  const items = t.add([
    { type: 'side-question', uuid: 's1', question: 5, timestamp: '2026-01-01T10:01:00Z' },
    { type: 'side-question', question: 'why?', timestamp: '2026-01-01T10:02:00Z' },
  ]);
  assert.deepEqual(
    items.map((i) => i.id),
    ['u1:0'],
  );
});

test('a side question is placed by its time, past a message that has none', () => {
  const items = new Transcript().add([textEntry('user', 'u1', 'untimed'), textEntry('assistant', 'a1', 'first', '2026-01-01T10:00:00Z'), textEntry('assistant', 'a2', 'later', '2026-01-01T10:05:00Z'), { type: 'side-question', uuid: 's1', question: 'why?', answer: 7, timestamp: '2026-01-01T10:01:00Z' }]);
  assert.deepEqual(
    items.map((i) => i.id),
    ['u1:0', 'a1:0', 's1', 'a2:0'],
  );
  assert.equal(items[2].detail, 'why?', 'an answer that is not text is left out');
});

test('a side question that goes in before a tool leaves the tools above it where they are', () => {
  const tool = (uuid, id, time) => ({ type: 'assistant', uuid, timestamp: time, message: { role: 'assistant', content: [{ type: 'tool_use', id, name: 'Bash', input: { command: 'ls' } }] } });
  const result = (uuid, id, text) => ({ type: 'user', uuid, timestamp: '2026-01-01T10:06:00Z', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });
  const transcript = new Transcript();
  transcript.add([tool('a1', 'above', '2026-01-01T10:00:00Z'), tool('a2', 'below', '2026-01-01T10:05:00Z'), { type: 'side-question', uuid: 's1', question: 'why?', timestamp: '2026-01-01T10:01:00Z' }]);
  const items = transcript.add([result('u1', 'above', 'one'), result('u2', 'below', 'two')]);
  assert.deepEqual(
    items.map((i) => [i.kind, i.result]),
    [
      ['tool', 'one'],
      ['notice', undefined],
      ['tool', 'two'],
    ],
  );
});

test('a side question newer than everything read goes last', () => {
  const items = new Transcript().add([textEntry('assistant', 'a1', 'first', '2026-01-01T10:00:00Z'), { type: 'side-question', uuid: 's1', question: 'why?', timestamp: '2026-01-01T10:09:00Z' }]);
  assert.deepEqual(
    items.map((i) => i.id),
    ['a1:0', 's1'],
  );
});

test('a side question whose time cannot be read is not placed', () => {
  const items = new Transcript().add([textEntry('assistant', 'a1', 'first', '2026-01-01T10:00:00Z'), { type: 'side-question', uuid: 's1', question: 'why?' }]);
  assert.deepEqual(
    items.map((i) => i.id),
    ['a1:0'],
  );
});

test('JSON that is not an object is no tool input', () => {
  assert.equal(inputObject('5'), null);
  assert.equal(inputObject('null'), null);
  assert.deepEqual(inputObject('{"a":1}'), { a: 1 });
});

test('a side of an edit that is missing or not text adds no lines', () => {
  assert.deepEqual(diffLines('Edit', { new_string: 'x' }), { lines: [{ sign: '+', text: 'x' }], more: 0 });
  assert.deepEqual(diffLines('Write', { content: 42 }), { lines: [], more: 0 });
});

test('a patch is read from input or patch, and one with neither has no lines', () => {
  const added = { lines: [{ sign: '+', text: 'a' }], more: 0 };
  assert.deepEqual(diffLines('apply_patch', { input: '+a' }), added);
  assert.deepEqual(diffLines('apply_patch', { patch: '+a' }), added);
  assert.deepEqual(diffLines('apply_patch', {}), { lines: [], more: 0 });
  assert.deepEqual(diffLines('apply_patch', undefined), { lines: [], more: 0 });
});

test('a folder or a bare line number is not a file to open', () => {
  assert.equal(looksLikePath('src/'), false);
  assert.equal(looksLikePath('~/'), false);
  assert.equal(localLinkPath(':12'), null);
  assert.equal(localLinkPath('src/a.ts:12'), 'src/a.ts');
});

test('a plan is titled by its heading cut to 200, else by its file, else "Plan"', () => {
  const plan = (input) => planOf({ kind: 'tool', id: 't', name: 'ExitPlanMode', summary: '', input });
  assert.equal(plan({ plan: `# ${'x'.repeat(201)}` }).title, `${'x'.repeat(200)}…`);
  assert.equal(plan({ planFilePath: '/p/plans/tidy-up.md' }).title, 'tidy-up');
  assert.equal(plan({ plan: '#' }).title, 'Plan');
});

test('a time row already in the list passes through and gets no separator of its own', () => {
  const old = { kind: 'time', id: 'time:old', label: 'Old' };
  const item = { kind: 'user', id: 'a', text: 'hi', time: '2026-01-01T10:00:00Z' };
  const row = { kind: 'item', id: 'a', item };
  const out = withSeparators([old, row], Date.parse('2026-01-01T12:00:00Z'));
  assert.deepEqual(out, [old, { kind: 'time', id: 'time:a', label: 'Today, 10:00' }, row]);
});

test('what is not an object, in the entries or in a message, is passed over', () => {
  const t = new Transcript();
  const items = t.add([null, 'text', 5, { type: 'user', message: 'text' }, blockEntry('a1', null, 'x', { type: 'text', text: 'hi' })]);
  assert.deepEqual(
    items.map((i) => [i.id, i.text]),
    [['a1:2', 'hi']],
  );
  assert.deepEqual(diffLines('MultiEdit', { edits: [null, 'x', { new_string: 'a' }] }), { lines: [{ sign: '+', text: 'a' }], more: 0 });
});

test('an id, a name or a time that is not text reads as its text', () => {
  const entry = { type: 'assistant', uuid: 7, timestamp: 2026, message: { content: [{ type: 'tool_use', id: 5, name: 9 }] } };
  const result = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 5, content: 'done' }] } };
  const [item] = new Transcript().add([entry, result]);
  assert.deepEqual([item.id, item.name, item.time, item.result], ['5', '9', '2026', 'done']);
});

test('the prompts of a conversation: what was typed and the commands, on one line, without what the CLI wrote', () => {
  const image = { uri: 'data:image/png;base64,0', mediaType: 'image/png' };
  const items = [
    { kind: 'user', id: 'u1', text: 'one\n  two', time: '2026-03-01T10:00:00Z' },
    { kind: 'assistant', id: 'a1', text: 'ok' },
    { kind: 'command', id: 'c1', text: '/review src' },
    { kind: 'user', id: 'u2', text: '[Request interrupted by user]' },
    { kind: 'user', id: 'u3', text: '', images: [image] },
    { kind: 'user', id: 'u4', text: ' ', images: [image, image] },
    { kind: 'user', id: 'u5', text: '' },
  ];
  assert.deepEqual(promptsOf(items), [
    { id: 'u1', label: 'one two', time: Date.parse('2026-03-01T10:00:00Z') },
    { id: 'c1', label: '/review src', time: undefined },
    { id: 'u3', label: 'Image', time: undefined },
    { id: 'u4', label: '2 images', time: undefined },
    { id: 'u5', label: '0 images', time: undefined },
  ]);
});
