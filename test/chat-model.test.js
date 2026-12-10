// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The chat model the desktop's Chat view and the phone share
// (shared/src/chat): a session's transcript as chat items, the rows the chat
// draws from them, the files its messages and tools name, and the generative
// UI (show_ui) cards. The first four blocks are the phone's tests of these
// modules, which moved here with them; the last block is genui.ts and what it
// changes in the other modules.
//
//   node testing/run-node-tests.mjs test/chat-model.test.js

const { test, describe, it } = require('node:test');
const assert = require('node:assert/strict');

const paths = require('../testing/paths');
const shared = (name) => require(paths.file(`shared/src/chat/${name}`));

const { cleanText, toolSummary, Transcript } = shared('transcript');
const { groupTools, timeLabel, toolKind, toolsSummary, withSeparators } = shared('chat-groups');
const { homeShort, isFolderPath, localLinkPath, looksLikePath, pathsInText, planOf, planTitle, stripLocation, toolFilePath } = shared('file-refs');
const { commandOf, diffLines } = shared('tool-details');
const { GENUI_ID_PATTERN, genUiIdIn, genUiOf, isShowUiName } = shared('genui');

// ---- transcript (moved from the phone's tests) ----
{
  const user = (uuid, content, extra = {}) => ({ type: 'user', uuid, message: { role: 'user', content }, ...extra });
  const assistant = (uuid, content) => ({ type: 'assistant', uuid, message: { role: 'assistant', content } });

  test('user and assistant text become chat items; other entries are skipped', () => {
    const t = new Transcript();
    const items = t.add([
      { type: 'file-history-snapshot' },
      user('u1', 'Fix the login page'),
      user('meta', 'Caveat: internal', { isMeta: true }),
      assistant('a1', [{ type: 'thinking', thinking: 'hmm' }, { type: 'text', text: 'Looking at **login.ts**.' }]),
    ]);
    assert.deepEqual(items.map((i) => [i.kind, 'text' in i ? i.text : '']), [
      ['user', 'Fix the login page'],
      ['assistant', 'Looking at **login.ts**.'],
    ]);
  });

  test('a tool call gets its result when the result arrives, even in a later read', () => {
    const t = new Transcript();
    t.add([assistant('a1', [{ type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'npm test\n--verbose', description: 'Run tests' } }])]);
    assert.partialDeepStrictEqual(t.items[0], { kind: 'tool', name: 'Bash', summary: 'npm test' });
    assert.ok(!Object.hasOwn(t.items[0], 'result'));
    const before = t.items;
    const after = t.add([user('u2', [{ type: 'tool_result', tool_use_id: 'toolu_1', content: [{ type: 'text', text: '3 passed' }], is_error: false }])]);
    assert.notStrictEqual(after, before);
    assert.partialDeepStrictEqual(after[0], { kind: 'tool', result: '3 passed', error: false });
    assert.equal(after.length, 1);
  });

  const notice = (summary, extra = '') => `<task-notification>\n<task-id>a1</task-id>\n<status>completed</status>\n<summary>${summary}</summary>\n<note>Fires each time.</note>\n${extra}</task-notification>`;

  test('a background task notification is one compact line with its report, not a message of the user', () => {
    const t = new Transcript();
    const items = t.add([
      user('n1', notice('Agent "Pairing" finished', '<result>**Short answers:**\nUse `<result>` tags.</result></result>\n<usage><tool_uses>4</tool_uses></usage>\n'), { origin: { kind: 'task-notification' }, timestamp: '2026-01-02T10:00:00Z' }),
      // An older transcript, without the mark; a command has no report.
      user('n2', notice('Background command "Run tests" completed (exit code 0)')),
    ]);
    assert.deepEqual(items, [
      { kind: 'notice', id: 'n1:0', text: 'Agent "Pairing" finished', detail: '**Short answers:**\nUse `<result>` tags.</result>', time: '2026-01-02T10:00:00Z' },
      { kind: 'notice', id: 'n2:0', text: 'Background command "Run tests" completed (exit code 0)', time: undefined },
    ]);
  });

  test('a notification that a person pasted stays their message; one without a summary still reads as a line', () => {
    const t = new Transcript();
    const items = t.add([
      user('p1', notice('Agent "Pairing" finished'), { origin: { kind: 'human' } }),
      user('n1', '<task-notification>\n<task-id>a1</task-id>\n</task-notification>', { origin: { kind: 'task-notification' } }),
    ]);
    assert.deepEqual(items.map((i) => i.kind), ['user', 'notice']);
    assert.equal(items[1].text, 'Background task update');
  });

  const aside = (uuid, timestamp, question) => ({ type: 'side-question', uuid, timestamp, question });
  const at = (minute) => `2026-01-02T10:0${minute}:00.000Z`;

  test('a side question is a line in its place by time, once, and a tool still gets its result', () => {
    const t = new Transcript();
    const asked = aside('btw:1', at(1), 'what is a cursor?\nin short');
    t.add([
      { ...user('u1', 'Start'), timestamp: at(0) },
      { ...assistant('a1', [{ type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'ls' } }]), timestamp: at(2) },
      asked,
    ]);
    const items = t.add([{ ...user('u2', [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'done' }]), timestamp: at(3) }, asked]);
    assert.deepEqual(items.map((i) => i.kind), ['user', 'notice', 'tool']);
    assert.deepEqual(items[1], {
      kind: 'notice', id: 'btw:1', text: '/btw what is a cursor?', time: at(1),
      detail: 'what is a cursor?\nin short\n\n_No answer saved. Turn on "Save /btw answers" in Settings › Claude Code to keep the next ones._',
    });
    assert.equal(items[2].result, 'done');
  });

  test('an answer that arrives later fills the line of its question, which says so while it has none', () => {
    const t = new Transcript();
    const asked = aside('btw:1', at(1), 'why?');
    const before = t.add([{ ...user('u1', 'Start'), timestamp: at(0) }, asked]);
    const after = t.add([{ ...asked, answer: 'Because **so**.' }]);
    assert.notStrictEqual(after, before);
    assert.equal(after.length, 2);
    assert.equal(after[1].detail, 'why?\n\n**Answer**\n\nBecause **so**.');
    assert.strictEqual(t.add([{ ...asked, answer: 'Because **so**.' }]), after);
  });

  test('a side question older than what was read waits for the earlier messages', () => {
    const t = new Transcript();
    const first = t.add([{ ...user('u2', 'Later'), timestamp: at(5) }, aside('btw:1', at(1), 'why?')]);
    assert.deepEqual(first.map((i) => i.id), ['u2:0']);
    const all = t.prepend([{ ...user('u1', 'Start'), timestamp: at(0) }]);
    assert.deepEqual(all.map((i) => i.id), ['u1:0', 'btw:1', 'u2:0']);
  });

  test('slash commands and their output read as one item', () => {
    const t = new Transcript();
    const items = t.add([
      user('c1', '<command-name>/compact</command-name>\n<command-message>compact</command-message>\n<command-args>keep the plan</command-args>'),
      user('c2', '<local-command-stdout>Compacted.</local-command-stdout>'),
    ]);
    assert.deepEqual(items, [{ kind: 'command', id: 'c1:0', text: '/compact keep the plan', output: 'Compacted.', time: undefined }]);
  });

  test('the summary a compaction leaves is a compact item, not a message of the user', () => {
    const t = new Transcript();
    const summary = 'This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion of the conversation.\n\nSummary:\n1. Fix the login page';
    const items = t.add([
      user('s1', summary, { isCompactSummary: true, isVisibleInTranscriptOnly: true }),
      // An older transcript, without the mark.
      user('s2', `${summary}<system-reminder>tools used</system-reminder>`),
      user('u1', 'Now the signup page'),
    ]);
    assert.deepEqual(items.map((i) => i.kind), ['compact', 'compact', 'user']);
    assert.partialDeepStrictEqual(items[1], { kind: 'compact', id: 's2:0', text: summary });
  });

  test('nothing new keeps the same array, so the list does not re-render', () => {
    const t = new Transcript();
    const first = t.add([user('u1', 'hi')]);
    assert.equal(t.add([{ type: 'summary' }]), first);
  });

  test('text loses Claude Code wrappers; tool summaries stay one short line', () => {
    assert.equal(cleanText('Do it<system-reminder>secret context</system-reminder> <b>now</b>'), 'Do it now');
    assert.equal(toolSummary('Read', { file_path: '/src/app.ts' }), '/src/app.ts');
    assert.equal(toolSummary('Grep', { pattern: 'TODO', path: '/src' }), 'TODO');
    assert.equal(toolSummary('Custom', { anything: 'x'.repeat(200) }).length, 161);
    assert.equal(toolSummary('None', null), '');
  });

  test('terminal colour codes are taken out of command output and tool results', () => {
    const t = new Transcript();
    const items = t.add([
      user('c1', '<command-name>/model</command-name>'),
      user('c2', '<local-command-stdout>Set model to \x1b[1mSonnet\x1b[22m\x1b[2m and saved\x1b[22m</local-command-stdout>'),
      assistant('a1', [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }]),
      user('u1', [{ type: 'tool_result', tool_use_id: 't1', content: '\x1b[34mdir\x1b[0m file\x1b]8;;http://x\x07' }]),
    ]);
    assert.partialDeepStrictEqual(items[0], { kind: 'command', output: 'Set model to Sonnet and saved' });
    assert.partialDeepStrictEqual(items[1], { kind: 'tool', result: 'dir file' });
  });

  const png = (data) => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data } });

  test('a user message with images is one item with its text and the images as data URIs', () => {
    const t = new Transcript();
    const items = t.add([user('u1', [png('aGVsbG8='), { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'd29ybGQ=' } }, { type: 'text', text: 'What is wrong here?' }])]);
    assert.equal(items.length, 1);
    assert.partialDeepStrictEqual(items[0], {
      kind: 'user',
      text: 'What is wrong here?',
      images: [
        { uri: 'data:image/png;base64,aGVsbG8=', mediaType: 'image/png' },
        { uri: 'data:image/jpeg;base64,d29ybGQ=', mediaType: 'image/jpeg' },
      ],
    });
    assert.ok(!JSON.stringify(items).includes('[image]'));
  });

  test('images without text still make an item; images that are not inline data are left out', () => {
    const t = new Transcript();
    const items = t.add([
      user('u1', [png('aGk=')]),
      user('u2', [{ type: 'image', source: { type: 'url', url: 'https://example.com/a.png' } }, { type: 'text', text: 'and this' }]),
    ]);
    assert.deepEqual(items, [
      { kind: 'user', id: 'u1:0', text: '', images: [{ uri: 'data:image/png;base64,aGk=', mediaType: 'image/png' }], time: undefined },
      { kind: 'user', id: 'u2:1', text: 'and this', time: undefined },
    ]);
  });

  test('a tool result with a screenshot gives the tool item that image', () => {
    const t = new Transcript();
    const items = t.add([
      assistant('a1', [{ type: 'tool_use', id: 't1', name: 'mcp__browser__screenshot', input: { fullPage: true } }]),
      user('u1', [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'Took a screenshot' }, png('c2hvdA==')] }]),
    ]);
    assert.equal(items.length, 1);
    assert.partialDeepStrictEqual(items[0], { kind: 'tool', result: 'Took a screenshot', images: [{ uri: 'data:image/png;base64,c2hvdA==', mediaType: 'image/png' }] });
  });

  test('a tool call keeps its input, for the details of Edit, Write and Bash', () => {
    const t = new Transcript();
    const input = { file_path: '/src/app.ts', old_string: 'let a = 1;', new_string: 'const a = 1;' };
    const items = t.add([assistant('a1', [{ type: 'tool_use', id: 't1', name: 'Edit', input }])]);
    assert.partialDeepStrictEqual(items[0], { kind: 'tool', name: 'Edit', summary: '/src/app.ts', input });
  });

  test('with thinking on, Claude\'s thinking is an item of its own (empty thinking is not)', () => {
    const t = new Transcript({ thinking: true });
    const items = t.add([
      assistant('a1', [{ type: 'thinking', thinking: 'Check the header first.' }]),
      assistant('a2', [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text: 'The header is fine.' }]),
    ]);
    assert.deepEqual(items.map((i) => [i.kind, 'text' in i ? i.text : '']), [
      ['thinking', 'Check the header first.'],
      ['assistant', 'The header is fine.'],
    ]);
  });

  test('a tool result counts its lines before it is cut short', () => {
    const t = new Transcript();
    const file = Array.from({ length: 300 }, (_, i) => `${String(i + 1).padStart(6)}\tconst line${i} = ${i};`).join('\n');
    const items = t.add([
      assistant('a1', [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/src/big.ts' } }]),
      user('u1', [{ type: 'tool_result', tool_use_id: 't1', content: `${file}\n\n<system-reminder>Whenever you read a file…</system-reminder>\n` }]),
    ]);
    assert.partialDeepStrictEqual(items[0], { kind: 'tool', lines: 300 });
    assert.ok(items[0].result.length < 2100);
  });

  test('the output of a slash command is a new item, so the list shows it', () => {
    const t = new Transcript();
    const first = t.add([user('c1', '<command-name>/cost</command-name>')]);
    const command = first[0];
    const after = t.add([user('c2', '<local-command-stdout>$0.12</local-command-stdout>')]);
    assert.notStrictEqual(after[0], command);
    assert.partialDeepStrictEqual(after[0], { kind: 'command', output: '$0.12' });
  });

  // --- earlier messages, put before the ones already there ---

  const texts = (items) => items.map((i) => i.text ?? i.name);

  test('earlier entries go before the items already there, which stay the same', () => {
    const t = new Transcript();
    const before = t.add([user('u2', 'third'), assistant('a2', [{ type: 'text', text: 'fourth' }])]);
    const after = t.prepend([user('u1', 'first'), assistant('a1', [{ type: 'text', text: 'second' }])]);
    assert.deepEqual(texts(after), ['first', 'second', 'third', 'fourth']);
    assert.notStrictEqual(after, before);
    assert.equal(after[2], before[0]);
    assert.equal(after[3], before[1]);
  });

  test('a tool call that comes with the earlier entries gets the result that was read before it', () => {
    const t = new Transcript();
    t.add([user('u2', [{ type: 'tool_result', tool_use_id: 'toolu_1', content: '3 passed', is_error: true }]), user('u3', 'ok')]);
    assert.deepEqual(texts(t.items), ['ok']);
    const items = t.prepend([user('u1', 'test it'), assistant('a1', [{ type: 'tool_use', id: 'toolu_1', name: 'Bash', input: {} }])]);
    assert.deepEqual(texts(items), ['test it', 'Bash', 'ok']);
    assert.partialDeepStrictEqual(items[1], { kind: 'tool', result: '3 passed', lines: 1, error: true });
  });

  test('a result can wait for its call through more than one page', () => {
    const t = new Transcript();
    t.add([user('u3', 'last')]);
    t.prepend([user('r1', [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'done' }]), user('u2', 'middle')]);
    const items = t.prepend([assistant('a1', [{ type: 'tool_use', id: 'toolu_1', name: 'Bash', input: {} }])]);
    assert.deepEqual(texts(items), ['Bash', 'middle', 'last']);
    assert.partialDeepStrictEqual(items[0], { result: 'done' });
  });

  test('a tool still running gets its own result after earlier entries moved it', () => {
    const t = new Transcript();
    t.add([assistant('a2', [{ type: 'tool_use', id: 'toolu_2', name: 'Read', input: {} }])]);
    t.prepend([user('u1', 'first'), assistant('a1', [{ type: 'tool_use', id: 'toolu_1', name: 'Bash', input: {} }])]);
    const items = t.add([user('u2', [{ type: 'tool_result', tool_use_id: 'toolu_2', content: 'the file' }])]);
    assert.partialDeepStrictEqual(items[2], { name: 'Read', result: 'the file' });
    assert.ok(!Object.hasOwn(items[1], 'result'));
  });

  test('entries without an id (Codex, OpenCode) never share one, whichever page they come from', () => {
    const said = (text) => ({ type: 'user', message: { content: [{ type: 'text', text }] } });
    const t = new Transcript();
    t.add([said('e'), said('f')]);
    t.prepend([said('c'), said('d')]);
    t.prepend([said('a'), said('b')]);
    const items = t.add([said('g')]);
    assert.deepEqual(texts(items), ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  });

  test('an earlier page keeps the thinking when the chat shows it', () => {
    const t = new Transcript({ thinking: true });
    const items = t.prepend([assistant('a1', [{ type: 'thinking', thinking: 'hmm' }])]);
    assert.deepEqual(items.map((i) => i.kind), ['thinking']);
  });
}

// ---- chat-groups (moved from the phone's tests) ----
{
  const tool = (id, name, done = true, time) => ({ kind: 'tool', id, name, summary: id, ...(done ? { result: 'ok' } : {}), time });
  const user = (id, text, time) => ({ kind: 'user', id, text, time });
  const assistant = (id, text, time) => ({ kind: 'assistant', id, text, time });
  const thinking = (id) => ({ kind: 'thinking', id, text: 'hmm' });

  /** A row as a short string, to compare whole lists. */
  const shape = (row) => (row.kind === 'tools' ? `tools(${row.items.map((i) => i.id).join(',')})${row.running ? '*' : ''}`
    : row.kind === 'time' ? `time(${row.label})` : `${row.item.id}${row.running ? '*' : ''}`);

  describe('groupTools', () => {
    it('folds consecutive tool calls into one group that says what they did', () => {
      const rows = groupTools([user('u', 'fix it'), tool('t1', 'Read'), tool('t2', 'Read'), tool('t3', 'Bash'), tool('t4', 'Edit'), assistant('a', 'Done.')]);
      assert.deepEqual(rows.map(shape), ['u', 'tools(t1,t2,t3,t4)', 'a']);
      const group = rows[1];
      assert.equal(group.summary, 'Read 2 files, ran 1 command, edited 1 file');
      assert.deepEqual(group.tools.map((t) => t.id), ['t1', 't2', 't3', 't4']);
    });

    it('keeps a single tool call as a plain row', () => {
      assert.deepEqual(groupTools([user('u', 'test'), tool('t1', 'Bash'), assistant('a', 'Passed.')]).map(shape), ['u', 't1', 'a']);
    });

    it('starts a new group after a message', () => {
      const rows = groupTools([tool('t1', 'Read'), tool('t2', 'Grep'), assistant('a', 'Found it.'), tool('t3', 'Edit'), tool('t4', 'Bash'), user('u', 'thanks'), tool('t5', 'Read')]);
      assert.deepEqual(rows.map(shape), ['tools(t1,t2)', 'a', 'tools(t3,t4)', 'u', 't5']);
    });

    it('folds the thinking between tool calls into their group and leaves the thinking around it outside', () => {
      const rows = groupTools([thinking('k1'), tool('t1', 'Read'), thinking('k2'), tool('t2', 'Read'), thinking('k3'), assistant('a', 'ok')]);
      assert.deepEqual(rows.map(shape), ['k1', 'tools(t1,k2,t2)', 'k3', 'a']);
    });

    it('marks the last group running while its last tool has no result', () => {
      assert.deepEqual(groupTools([tool('t1', 'Read'), tool('t2', 'Bash', false)]).map(shape), ['tools(t1,t2)*']);
      assert.deepEqual(groupTools([tool('t1', 'Read'), tool('t2', 'Bash')]).map(shape), ['tools(t1,t2)']);
      // Only the last one: an older call without a result is not running.
      assert.deepEqual(groupTools([tool('t1', 'Read'), tool('t2', 'Bash', false), assistant('a', 'x'), tool('t3', 'Read'), tool('t4', 'Read')]).map(shape), ['tools(t1,t2)', 'a', 'tools(t3,t4)']);
      assert.deepEqual(groupTools([user('u', 'go'), tool('t1', 'Bash', false)]).map(shape), ['u', 't1*']);
    });
  });

  describe('tool kinds and summaries', () => {
    it('sorts tools by what they do', () => {
      assert.deepEqual(['Read', 'Grep', 'Glob', 'Bash', 'Edit', 'MultiEdit', 'Write', 'WebFetch', 'WebSearch', 'Task', 'exec_command', 'apply_patch', 'mcp__x__y'].map(toolKind), ['read', 'search', 'search', 'command', 'edit', 'edit', 'write', 'fetch', 'websearch', 'agent', 'command', 'edit', 'other']);
    });

    it('counts each kind once, in the order they first ran', () => {
      assert.equal(toolsSummary([tool('a', 'Grep'), tool('b', 'Write'), tool('c', 'TodoWrite'), tool('d', 'mcp__x__y'), tool('e', 'Glob')]), 'Searched for 2 patterns, wrote 1 file, used 2 tools');
      assert.equal(toolsSummary([tool('a', 'Bash'), tool('b', 'Bash')]), 'Ran 2 commands');
    });
  });

  describe('withSeparators', () => {
    const at = (day, hour, minute) => new Date(2026, 10, day, hour, minute).toISOString();
    const now = new Date(2026, 10, 3, 18, 0).getTime();

    it('puts the time above the first message, and again after more than 30 minutes', () => {
      const rows = withSeparators(groupTools([
        user('u1', 'a', at(3, 9, 12)),
        assistant('a1', 'b', at(3, 9, 40)),
        user('u2', 'c', at(3, 10, 11)),
        assistant('a2', 'd', at(3, 10, 12)),
      ]), now);
      assert.deepEqual(rows.map(shape), ['time(Today, 09:12)', 'u1', 'a1', 'time(Today, 10:11)', 'u2', 'a2']);
    });

    it('puts the time above the first message of a new day, however short the gap', () => {
      const rows = withSeparators(groupTools([user('u1', 'a', at(2, 23, 50)), assistant('a1', 'b', at(3, 0, 5))]), now);
      assert.deepEqual(rows.map(shape), ['time(Yesterday, 23:50)', 'u1', 'time(Today, 00:05)', 'a1']);
    });

    it('times a group by its first tool and skips rows without a time', () => {
      const rows = withSeparators(groupTools([user('u1', 'a'), tool('t1', 'Read', true, at(3, 9, 0)), tool('t2', 'Read', true, at(3, 9, 1))]), now);
      assert.deepEqual(rows.map(shape), ['u1', 'time(Today, 09:00)', 'tools(t1,t2)']);
    });

    it('names older days by their date', () => {
      assert.equal(timeLabel(new Date(2026, 10, 3, 7, 5).getTime(), now), 'Today, 07:05');
      assert.match(timeLabel(new Date(2026, 9, 20, 14, 30).getTime(), now), /20.*14:30$/);
      assert.match(timeLabel(new Date(2025, 9, 20, 14, 30).getTime(), now), /2025.*14:30$/);
    });
  });
}

// ---- file-refs (moved from the phone's tests) ----
{
  const tool = (id, name, input, result) => ({ kind: 'tool', id, name, summary: id, input, ...(result !== undefined ? { result } : {}) });

  describe('paths in a message', () => {
    it('takes `code` that names a file for a path', () => {
      for (const text of [
        'src/remote/pairing.ts:25-63', 'client.ts:84', 'remote-server.js', 'main.js:1546-1592', 'package.json', 'README.md',
        '~/.claude/plans/brave-otter.md', './scripts/build.sh', '../axiboard/remote-api.js', '/Users/me/code/app/index.tsx',
        '.env', '.gitignore', 'Makefile', 'src/App.tsx#L12-L30', '@/components/ChatView.tsx', '~/.zshrc',
      ]) assert.deepEqual([text, looksLikePath(text)], [text, true]);
    });

    it('leaves code, commands, addresses and versions alone', () => {
      for (const text of [
        'useState', 'pairingLink()', 'safeStorage', '0.0.0.0', 'v1.2.3', '/compact', '/plan', 'ws://${host}:${port}',
        'https://example.com/a.md', 'npm run lint', 'origin/main', 'feat/x', 'a//b.ts', '*.md', 'process.env', 'e.g.', '..', '~',
      ]) assert.deepEqual([text, looksLikePath(text)], [text, false]);
    });

    it('drops the line a path points at', () => {
      assert.equal(stripLocation('src/a.ts:12'), 'src/a.ts');
      assert.equal(stripLocation('src/a.ts:12-30'), 'src/a.ts');
      assert.equal(stripLocation('src/a.ts:12:5'), 'src/a.ts');
      assert.equal(stripLocation('src/a.ts#L12-L30'), 'src/a.ts');
      assert.equal(stripLocation('src/a.ts'), 'src/a.ts');
    });

    it('opens links to files and leaves web and mail links to the browser', () => {
      assert.equal(localLinkPath('src/components/ChatView.tsx#L12'), 'src/components/ChatView.tsx');
      assert.equal(localLinkPath('file:///Users/me/My%20Plan.md'), '/Users/me/My Plan.md');
      assert.equal(localLinkPath('/Users/me/a.md'), '/Users/me/a.md');
      assert.equal(localLinkPath('https://docs.expo.dev'), null);
      assert.equal(localLinkPath('mailto:a@b.c'), null);
      assert.equal(localLinkPath('#section'), null);
      assert.equal(localLinkPath('guide.md#the-cluster'), 'guide.md');
      assert.equal(localLinkPath('docs/my%20file.md#setup'), 'docs/my file.md');
      assert.equal(localLinkPath('README.md:3'), 'README.md');
      assert.equal(localLinkPath(''), null);
    });

    it('shortens the home folder to ~', () => {
      assert.equal(homeShort('/Users/alice/.claude/plans/x.md'), '~/.claude/plans/x.md');
      assert.equal(homeShort('/home/ana/x.md'), '~/x.md');
      assert.equal(homeShort('/opt/x.md'), '/opt/x.md');
    });
  });

  describe('the file of a tool', () => {
    it('is the file a tool read or changed', () => {
      assert.equal(toolFilePath('Read', { file_path: '/code/a.ts', limit: 20 }), '/code/a.ts');
      assert.equal(toolFilePath('Write', { file_path: '/Users/me/.claude/plans/x.md', content: '# X' }), '/Users/me/.claude/plans/x.md');
      assert.equal(toolFilePath('NotebookEdit', { notebook_path: '/code/n.ipynb' }), '/code/n.ipynb');
      // Codex's arguments come as JSON text.
      assert.equal(toolFilePath('read_file', '{"path":"/code/b.rs"}'), '/code/b.rs');
    });

    it('is none for a search or a command', () => {
      assert.equal(toolFilePath('Grep', { pattern: 'x', path: '/code' }), null);
      assert.equal(toolFilePath('Bash', { command: 'ls' }), null);
      assert.equal(toolFilePath('Read', null), null);
    });
  });

  describe('a folder a tool names', () => {
    it('is spelled with a trailing slash', () => {
      assert.equal(isFolderPath('/code/src/'), true);
      assert.equal(isFolderPath('src\\'), true);
      assert.equal(isFolderPath('/code/src/app.ts'), false);
      assert.equal(isFolderPath('/code/src/app.ts:12'), false);
    });
  });

  describe('the plan of plan mode', () => {
    const plan = '# Axiboard ⇄ mobile via Cloudflare Tunnel\n\n## Context\nToday the phone…';
    const file = '/Users/me/.claude/plans/cloudflare-peppy-wozniak.md';

    it('comes from ExitPlanMode: its text, its file and its title', () => {
      assert.deepEqual(planOf(tool('t', 'ExitPlanMode', { plan, planFilePath: file })), { text: plan, file, title: 'Axiboard ⇄ mobile via Cloudflare Tunnel' });
      assert.deepEqual(planOf(tool('t', 'ExitPlanMode', { plan })), { text: plan, file: null, title: 'Axiboard ⇄ mobile via Cloudflare Tunnel' });
      assert.equal(planOf(tool('t', 'ExitPlanMode', { planFilePath: file }))?.title, 'cloudflare-peppy-wozniak');
    });

    it('is none for an ExitPlanMode without a plan, or another tool', () => {
      assert.equal(planOf(tool('t', 'ExitPlanMode', {})), null);
      assert.equal(planOf(tool('t', 'Write', { file_path: file, content: plan })), null);
      assert.equal(planOf({ kind: 'user', id: 'u', text: plan }), null);
    });

    it('is titled by its first heading, or its first line', () => {
      assert.equal(planTitle('Intro line\n# The heading\n'), 'The heading');
      assert.equal(planTitle('\n\n## Only a subheading\n'), 'Only a subheading');
      assert.equal(planTitle('Plain first line\nmore'), 'Plain first line');
      assert.equal(planTitle(''), '');
    });

    it('stays a row of its own between tool calls, and runs while it waits for an answer', () => {
      const shape = (row) => (row.kind === 'tools' ? `tools(${row.items.map((i) => i.id).join(',')})` : row.kind === 'item' ? `${row.item.id}${row.running ? '*' : ''}` : row.kind);
      const items = [tool('r1', 'Read', { file_path: '/a' }, 'x'), tool('r2', 'Read', { file_path: '/b' }, 'x'), tool('w', 'Write', { file_path: file }, 'ok'), tool('p', 'ExitPlanMode', { plan, planFilePath: file })];
      assert.deepEqual(groupTools(items).map(shape), ['tools(r1,r2,w)', 'p*']);
    });
  });

  it('plain text gives the paths it names, the punctuation around them left as text', () => {
    assert.deepEqual(pathsInText('See src/app.ts:12.'), ['See ', { path: 'src/app.ts:12' }, '.']);
    assert.deepEqual(pathsInText('(ChatView.tsx and "file-refs.ts"), done'), ['(', { path: 'ChatView.tsx' }, ' and "', { path: 'file-refs.ts' }, '"), done']);
    assert.deepEqual(pathsInText('No paths: useState, 0.0.0.0, https://example.com/a.md'), ['No paths: useState, 0.0.0.0, https://example.com/a.md']);
    assert.deepEqual(pathsInText('package.json'), [{ path: 'package.json' }]);
    assert.deepEqual(pathsInText(''), []);
  });
}

// ---- tool-details (moved from the phone's tests) ----
{
  test('an Edit shows the old lines as removed and the new ones as added', () => {
    assert.deepEqual(diffLines('Edit', { file_path: '/a.ts', old_string: 'let a = 1;\nlet b;', new_string: 'const a = 1;' }), {
      lines: [{ sign: '-', text: 'let a = 1;' }, { sign: '-', text: 'let b;' }, { sign: '+', text: 'const a = 1;' }],
      more: 0,
    });
    assert.deepEqual(diffLines('MultiEdit', { edits: [{ old_string: 'x', new_string: 'y' }, { old_string: 'p', new_string: 'q' }] }).lines.map((l) => l.sign + l.text), ['-x', '+y', '-p', '+q']);
  });

  test('a Write shows its content as added, cut short after the limit', () => {
    const content = Array.from({ length: 50 }, (_, i) => `line ${i}`).join('\n');
    const { lines, more } = diffLines('Write', { file_path: '/b.md', content }, 40);
    assert.equal(lines.length, 40);
    assert.deepEqual(lines[0], { sign: '+', text: 'line 0' });
    assert.equal(more, 10);
  });

  test("a Codex patch keeps its own + and - lines", () => {
    const patch = '*** Begin Patch\n*** Update File: a.ts\n@@\n-old\n+new\n context\n*** End Patch';
    assert.deepEqual(diffLines('apply_patch', patch).lines, [{ sign: '-', text: 'old' }, { sign: '+', text: 'new' }]);
    assert.deepEqual(diffLines('Read', { file_path: '/a.ts' }), { lines: [], more: 0 });
  });

  test('the command of a shell tool, from Claude or Codex', () => {
    assert.equal(commandOf({ command: 'npm test', description: 'Run' }), 'npm test');
    assert.equal(commandOf('{"cmd":"ls -la","workdir":"/tmp"}'), 'ls -la');
    assert.equal(commandOf({ command: ['bash', '-lc', 'git status'] }), 'git status');
    assert.equal(commandOf(null), '');
  });
}

// ---- genui ----
{
  const entry = (type, content) => ({ type, message: { role: type, content } });
  const call = (name, input, id = 'call_1') => entry('assistant', [{ type: 'tool_use', id, name, input }]);
  const result = (text, isError, id = 'call_1') => entry('user', [{ type: 'tool_result', tool_use_id: id, content: text, ...(isError === undefined ? {} : { is_error: isError }) }]);
  const SHOWN = 'Shown to the user in Axiboard: axiboard-ui://aB3dE5gH7j (Release plan)';
  const input = { title: 'Release plan', ui: 'root = Stack([Text("Hi")])' };
  const itemOf = (entries) => new Transcript().add(entries)[0];

  describe('show_ui names', () => {
    it('matches the axiboard server in each CLI\'s naming', () => {
      for (const name of [
        'mcp__axiboard__show_ui', // Claude Code
        'axiboard_show_ui', // OpenCode: <server>_<tool>
        'axiboard_app_show_ui', // OpenCode, when the user's configuration already has a server named axiboard
        'show_ui', // Codex, when the rollout keeps the server in a namespace field the mapping drops
      ]) {
        assert.equal(isShowUiName(name), true, name);
        assert.notEqual(genUiOf(itemOf([call(name, input)])), null, name);
      }
    });

    it('matches nothing else', () => {
      for (const name of [
        'mcp__other__show_ui', 'other_show_ui', 'mcp__axiboard__ui_reference', 'mcp__axiboard__list_sessions', 'axiboard_ui_reference',
        'show_ui_now', 'my_show_ui', 'mcp__axiboard__show_ui2', 'Show_UI', 'Bash', 'ExitPlanMode', '', 'tool',
      ]) {
        assert.equal(isShowUiName(name), false, name);
        assert.equal(genUiOf(itemOf([call(name, input)])), null, name);
      }
    });

    it('is none for an item that is not a tool call', () => {
      assert.equal(genUiOf({ kind: 'assistant', id: 'a', text: 'show_ui' }), null);
      assert.equal(genUiOf({ kind: 'user', id: 'u', text: 'axiboard-ui://aB3dE5gH7j' }), null);
    });
  });

  describe('genUiOf', () => {
    it('is running while the call has no result', () => {
      assert.deepEqual(genUiOf(itemOf([call('mcp__axiboard__show_ui', input)])), {
        title: 'Release plan', source: input.ui, id: null, error: null, running: true,
      });
    });

    it('has the id of the result once the call succeeded, in a later read too', () => {
      const t = new Transcript();
      t.add([call('mcp__axiboard__show_ui', input)]);
      assert.equal(genUiOf(t.items[0]).running, true);
      t.add([result(`${SHOWN}\nIt stays in the chat.`, false)]);
      assert.deepEqual(genUiOf(t.items[0]), { title: 'Release plan', source: input.ui, id: 'aB3dE5gH7j', error: null, running: false });
    });

    it('takes the result of a CLI that sends no is_error as a success', () => {
      assert.equal(genUiOf(itemOf([call('show_ui', input), result(SHOWN)])).id, 'aB3dE5gH7j');
    });

    it('has the text of the result and no id when the call failed', () => {
      const ref = genUiOf(itemOf([call('axiboard_show_ui', input), result('The UI has a syntax error at line 3.', true)]));
      assert.deepEqual(ref, { title: 'Release plan', source: input.ui, id: null, error: 'The UI has a syntax error at line 3.', running: false });
    });

    it('never takes an id from an error, and gives an error with no text one', () => {
      const ref = genUiOf(itemOf([call('mcp__axiboard__show_ui', input), result(SHOWN, true)]));
      assert.equal(ref.id, null);
      assert.equal(ref.error, SHOWN);
      assert.equal(genUiOf(itemOf([call('mcp__axiboard__show_ui', input), result('', true)])).error, 'The tool returned an error.');
    });

    it('is done with no id when the result does not carry one', () => {
      assert.deepEqual(genUiOf(itemOf([call('mcp__axiboard__show_ui', input), result('ok', false)])), {
        title: 'Release plan', source: input.ui, id: null, error: null, running: false,
      });
    });

    it('reads the input Codex passes as JSON text', () => {
      const ref = genUiOf(itemOf([call('show_ui', JSON.stringify(input), 'c9'), result(SHOWN, undefined, 'c9')]));
      assert.deepEqual(ref, { title: 'Release plan', source: input.ui, id: 'aB3dE5gH7j', error: null, running: false });
    });

    it('has a title and an empty source when the input lacks them', () => {
      assert.deepEqual(genUiOf(itemOf([call('mcp__axiboard__show_ui', {})])), { title: 'Interactive UI', source: '', id: null, error: null, running: true });
      assert.equal(genUiOf(itemOf([call('mcp__axiboard__show_ui', null)])).title, 'Interactive UI');
    });
  });

  describe('genUiIdIn', () => {
    it('is the first axiboard-ui id of a text', () => {
      assert.equal(genUiIdIn(SHOWN), 'aB3dE5gH7j');
      assert.equal(genUiIdIn('see axiboard-ui://0123456789 and axiboard-ui://zzzzzzzzzz'), '0123456789');
    });

    it('is none without a ten-character id', () => {
      assert.equal(genUiIdIn(''), null);
      assert.equal(genUiIdIn('axiboard-ui://short'), null);
      assert.equal(genUiIdIn('axiboard-ui://'), null);
      assert.equal(genUiIdIn('https://example.com/axiboard-ui'), null);
    });

    it('has a pattern each user builds a RegExp of', () => {
      assert.equal(typeof GENUI_ID_PATTERN, 'string');
      const all = [...'a axiboard-ui://aaaaaaaaaa b axiboard-ui://bbbbbbbbbb'.matchAll(new RegExp(GENUI_ID_PATTERN, 'g'))].map((m) => m[1]);
      assert.deepEqual(all, ['aaaaaaaaaa', 'bbbbbbbbbb']);
    });
  });

  describe('toolSummary of show_ui', () => {
    it('says Interactive UI and the title, in each naming', () => {
      for (const name of ['mcp__axiboard__show_ui', 'axiboard_show_ui', 'show_ui']) {
        assert.equal(toolSummary(name, input), 'Interactive UI: Release plan');
      }
      assert.equal(toolSummary('show_ui', JSON.stringify(input)), 'Interactive UI: Release plan');
      assert.equal(new Transcript().add([call('mcp__axiboard__show_ui', input)])[0].summary, 'Interactive UI: Release plan');
    });

    it('does not change for other tools', () => {
      assert.equal(toolSummary('mcp__other__show_ui', input), 'Release plan');
      assert.equal(toolSummary('Bash', { command: 'ls\nmore' }), 'ls');
    });
  });

  describe('groupTools and show_ui', () => {
    const tool = (id, name, done = true) => ({ kind: 'tool', id, name, summary: id, ...(done ? { result: id === 'u' ? SHOWN : 'ok' } : {}) });
    const shape = (row) => (row.kind === 'tools' ? `tools(${row.items.map((i) => i.id).join(',')})` : row.kind === 'item' ? `${row.item.id}${row.running ? '*' : ''}` : row.kind);

    it('never folds a show_ui call into a group, in any naming', () => {
      for (const name of ['mcp__axiboard__show_ui', 'axiboard_show_ui', 'show_ui']) {
        const items = [tool('r1', 'Read'), tool('r2', 'Read'), tool('u', name), tool('r3', 'Read'), tool('r4', 'Bash')];
        assert.deepEqual(groupTools(items).map(shape), ['tools(r1,r2)', 'u', 'tools(r3,r4)'], name);
      }
    });

    it('keeps two show_ui calls in a row as two rows, and a lone call between reads a row of its own', () => {
      const items = [tool('u1', 'mcp__axiboard__show_ui'), tool('u2', 'mcp__axiboard__show_ui')];
      assert.deepEqual(groupTools(items).map(shape), ['u1', 'u2']);
      assert.deepEqual(groupTools([tool('r1', 'Read'), tool('u', 'show_ui'), tool('r2', 'Read')]).map(shape), ['r1', 'u', 'r2']);
    });

    it('runs while its call has no result, as the latest tool row', () => {
      assert.deepEqual(groupTools([tool('r1', 'Read'), tool('r2', 'Read'), tool('u', 'mcp__axiboard__show_ui', false)]).map(shape), ['tools(r1,r2)', 'u*']);
    });

    it('still folds the tools of other servers that are named alike', () => {
      const items = [tool('r1', 'Read'), tool('u', 'mcp__other__show_ui'), tool('r2', 'Read')];
      assert.deepEqual(groupTools(items).map(shape), ['tools(r1,u,r2)']);
    });
  });
}
