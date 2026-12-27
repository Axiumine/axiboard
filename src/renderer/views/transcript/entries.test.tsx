// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the message viewer works out of a transcript's entries: the tool calls, the local commands, the results matched with
// their calls, and each kind of entry (titles, system and progress lines, messages).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { describeEntries, describeEntry, extractImages, extractResultText, getEntryText, mergeLocalCommandBlocks, mergeLocalCommandEntries, renderLocalCommand, renderToolUse, shortPath } from './entries';
import type { ContentView, EntryView, JsonlBlock, JsonlEntry, ToolBlockView } from './entries';

const toolUse = (name?: string, input?: Record<string, unknown>, id?: string): JsonlBlock => {
  const block: JsonlBlock = { type: 'tool_use' };
  if (name !== undefined) block.name = name;
  if (input) block.input = input;
  if (id !== undefined) block.id = id;
  return block;
};
const render = (name: string | undefined, input?: Record<string, unknown>): ToolBlockView => renderToolUse(toolUse(name, input));
const parts = (view: ToolBlockView): ContentView[] => view.content ?? [];

afterEach(() => {
  vi.restoreAllMocks();
});

describe('shortPath', () => {
  it('keeps the last three folders, and nothing for no path', () => {
    expect(shortPath('/a/b/c/d/e.ts')).toBe('c/d/e.ts');
    expect(shortPath('e.ts')).toBe('e.ts');
    expect(shortPath(undefined)).toBe('');
    expect(shortPath('')).toBe('');
  });
});

describe('the tool calls', () => {
  it('Read says the file, with the lines it reads', () => {
    expect(render('Read', { file_path: '/a/b/c/d.ts' }).summary).toBe('<code>b/c/d.ts</code>');
    expect(render('Read', { file_path: '/d.ts', offset: 10 }).summary).toBe('<code>/d.ts:10</code>');
    expect(render('Read', { file_path: '/d.ts', offset: 10, limit: 5 }).summary).toBe('<code>/d.ts:10-15</code>');
    expect(render('Read', { file_path: '/d.ts', limit: 5 }).summary).toBe('<code>/d.ts:0-5</code>');
    expect(render('Read', {}).summary).toBe('<code></code>');
    expect(render('Read', {}).label).toBe('Read');
  });

  it('Edit shows the lines taken out and put in, or no content for a call without them', () => {
    const edit = render('Edit', { file_path: '/x.ts', old_string: 'a\nb', new_string: 'c' });
    expect(edit.content).toEqual([
      {
        kind: 'diff',
        lines: [
          { sign: '-', text: 'a' },
          { sign: '-', text: 'b' },
          { sign: '+', text: 'c' },
        ],
      },
    ]);
    expect(render('Edit', { file_path: '/x.ts', old_string: 'a' }).content).toBeNull();
    expect(render('Edit', { file_path: '/x.ts', new_string: 'a' }).content).toBeNull();
    expect(render('Edit', {}).summary).toBe('<code></code>');
  });

  it('Write counts the lines and shows the content, an empty write only the count', () => {
    const write = render('Write', { file_path: '/x.ts', content: 'a\nb\nc' });
    expect(write.summary).toContain('3 lines');
    expect(write.content).toEqual([{ kind: 'collapsible', className: 'jsonl-tool-result', header: 'Content', body: 'a\nb\nc', expanded: true }]);
    const empty = render('Write', { file_path: '/x.ts' });
    expect(empty.summary).toContain('1 lines');
    expect(empty.content).toBeNull();
    expect(render('Write', {}).summary).toContain('<code></code>');
  });

  it('Bash shows the command, Grep the pattern and where, Glob the pattern', () => {
    expect(render('Bash', { command: 'ls -la' }).content).toEqual([{ kind: 'cmd', text: 'ls -la' }]);
    expect(render('Bash', {}).content).toEqual([{ kind: 'cmd', text: '' }]);
    expect(render('Grep', { pattern: 'foo<', path: '/a/b/c/d' }).summary).toBe('<code>foo&lt; in b/c/d</code>');
    expect(render('Grep', { pattern: 'foo' }).summary).toBe('<code>foo</code>');
    expect(render('Grep', {}).summary).toBe('<code></code>');
    expect(render('Glob', { pattern: '**/*.ts' }).summary).toBe('<code>**/*.ts</code>');
    expect(render('Glob', {}).summary).toBe('<code></code>');
  });

  it('Agent says its type and what it does', () => {
    expect(render('Agent', { description: 'Find <it>', subagent_type: 'Explore' }).summary).toBe('<span class="jsonl-tool-detail">Explore</span> Find &lt;it&gt;');
    expect(render('Agent', { description: 'Find' }).summary).toBe('Find');
    expect(render('Agent', {}).summary).toBeNull();
  });

  it('a tool that is not known shows its input as JSON, a call without a name is unknown, and a name like a property of Object is not a renderer', () => {
    const other = render('Mystery', { a: 1 });
    expect([other.label, other.summary]).toEqual(['Mystery', null]);
    expect(parts(other)).toEqual([{ kind: 'collapsible', className: 'jsonl-tool-result', header: 'Input', body: '{\n  "a": 1\n}', expanded: true }]);
    expect(renderToolUse({ type: 'tool_use' }).label).toBe('unknown');
    expect(render('toString', {}).label).toBe('toString');
    expect(parts(render('hasOwnProperty')).at(0)).toMatchObject({ body: '{}' });
  });

  it('an input that JSON cannot write is shown as text, and one that JSON writes as nothing is shown empty', () => {
    const circular: Record<string, unknown> = {};
    circular['self'] = circular;
    expect(parts(render('Mystery', circular)).at(0)).toMatchObject({ body: '[object Object]' });
    expect(parts(render('Mystery', { toJSON: () => undefined })).at(0)).toMatchObject({ body: '' });
  });

  it('a renderer that fails falls back to the JSON of the input', () => {
    const input = { file_path: { toString: 7 }, offset: 1 };
    Object.defineProperty(input, 'limit', {
      get: () => {
        throw new Error('bad');
      },
    });
    const view = render('Read', input);
    expect(view.label).toBe('Read');
    expect(parts(view).at(0)).toMatchObject({ kind: 'collapsible', header: 'Input' });
  });

  it('a tool with an action shows the action: what it types, clicks, presses, opens or runs', () => {
    const mcp = (action: string, extra: Record<string, unknown> = {}) => render('mcp__browser__act', { action, ...extra });
    expect(mcp('type', { text: 'hello' })).toMatchObject({ label: 'Type', summary: '<span class="jsonl-tool-detail">act</span> <code>hello</code>' });
    expect(mcp('type', { text: 'x'.repeat(90) }).summary).toContain('x'.repeat(80) + '...');
    expect(mcp('type').summary).toBe('<span class="jsonl-tool-detail">act</span>');
    expect(mcp('click', { selector: '#go' }).summary).toContain('<code>#go</code>');
    expect(mcp('click', { x: 4, y: 9 }).summary).toContain('<code>(4, 9)</code>');
    expect(mcp('click').summary).not.toContain('<code>');
    expect(mcp('key', { key: 'Enter' }).summary).toContain('<code>Enter</code>');
    expect(mcp('key').summary).not.toContain('<code>');
    expect(mcp('navigate', { url: 'https://example.test' }).summary).toContain('<code>https://example.test</code>');
    expect(mcp('navigate', { url: 'https://e.test/' + 'a'.repeat(90) }).summary).toContain('...</code>');
    expect(mcp('navigate').summary).not.toContain('<code>');
    expect(mcp('scroll', { direction: 'left' }).summary).toContain('left</span>');
    expect(mcp('scroll', { deltaY: 5 }).summary).toContain('down</span>');
    expect(mcp('scroll', { deltaY: -5 }).summary).toContain('up</span>');
    expect(mcp('javascript_exec', { text: 'alert(1)' })).toMatchObject({ label: 'JS Exec', content: [{ kind: 'cmd', text: 'alert(1)' }] });
    expect(mcp('javascript_exec').content).toBeNull();
    expect(mcp('hover').label).toBe('Hover');
    expect(mcp('teleport').label).toBe('teleport');
  });

  it('a tool with an action that cannot be shown falls back to the JSON of its input', () => {
    const input = { action: 'key' };
    Object.defineProperty(input, 'key', {
      get: () => {
        throw new Error('bad');
      },
      enumerable: true,
    });
    const view = render('mcp__x__y', input);
    expect(view.label).toBe('mcp__x__y');
  });

  it('a local command is a Bash block, with its output when it has one', () => {
    expect(renderLocalCommand({ cmd: 'ls', output: '' }).content).toEqual([{ kind: 'cmd', text: 'ls' }]);
    expect(renderLocalCommand({ cmd: 'ls', output: 'a.ts' })).toMatchObject({
      label: 'Bash',
      summary: '<span class="jsonl-tool-detail">local</span>',
      content: [
        { kind: 'cmd', text: 'ls' },
        { kind: 'cmd', text: 'a.ts' },
      ],
    });
  });
});

const say = (text: string, extra: Partial<JsonlEntry> = {}): JsonlEntry => ({ type: 'user', message: { content: text }, ...extra });

describe('the text of an entry', () => {
  it('is the message text, the content, or the text blocks joined, and none for anything else', () => {
    expect(getEntryText(say('hi'))).toBe('hi');
    expect(getEntryText({ type: 'user', content: 'plain' })).toBe('plain');
    expect(getEntryText({ message: { content: [{ type: 'text', text: 'a' }, { type: 'tool_use' }, { type: 'text', text: 'b' }] } })).toBe('a\nb');
    expect(getEntryText({ message: { content: [] } })).toBe('');
    expect(getEntryText({ message: { content: 7 } })).toBeNull();
    expect(getEntryText({})).toBeNull();
    expect(getEntryText(null)).toBeNull();
    expect(getEntryText(undefined)).toBeNull();
  });
});

describe('local commands across entries', () => {
  const caveat = say('<local-command-caveat>Caveat</local-command-caveat>');
  const input = say('<bash-input> ls -la </bash-input>');
  const stdout = say('<bash-stdout> a.ts </bash-stdout>');
  const stderr = say('<bash-stderr>oops</bash-stderr>');
  const plain = say('thanks');

  it('merges the caveat, the command and its output into one synthetic entry', () => {
    expect(mergeLocalCommandEntries([caveat, input, stdout, plain])).toEqual([{ _localCmd: { cmd: 'ls -la', output: 'a.ts' }, type: 'local-command' }, plain]);
  });

  it('puts the output and the errors of a command together, and a command with none has none', () => {
    const both = say('<bash-input>make</bash-input><bash-stdout>built</bash-stdout><bash-stderr>warn</bash-stderr>');
    expect(mergeLocalCommandEntries([both])[0]?._localCmd).toEqual({ cmd: 'make', output: 'built\nwarn' });
    expect(mergeLocalCommandEntries([input, stderr])[0]?._localCmd).toEqual({ cmd: 'ls -la', output: 'oops' });
    expect(mergeLocalCommandEntries([input, plain])[0]?._localCmd).toEqual({ cmd: 'ls -la', output: '' });
  });

  it('keeps the entries when what looks like a command cannot be read, and the ones that are not commands', () => {
    expect(mergeLocalCommandEntries([caveat, plain])).toEqual([caveat, plain]);
    expect(mergeLocalCommandEntries([caveat, { type: 'user', message: { content: [] } }])).toEqual([caveat, { type: 'user', message: { content: [] } }]);
    expect(mergeLocalCommandEntries([plain, { type: 'system' }])).toEqual([plain, { type: 'system' }]);
    expect(mergeLocalCommandEntries([])).toEqual([]);
  });
});

describe('local commands across blocks', () => {
  const text = (value: string): JsonlBlock => ({ type: 'text', text: value });

  it('keeps the blocks when none has a command, or the command cannot be read', () => {
    const blocks = [text('hello'), { type: 'tool_use' }];
    expect(mergeLocalCommandBlocks(blocks)).toBe(blocks);
    expect(mergeLocalCommandBlocks([{ type: 'text' }, { type: 'thinking', text: '<bash-input>x</bash-input>' }])).toHaveLength(2);
    const broken = [text('<bash-input>x'), text('rest')];
    expect(mergeLocalCommandBlocks(broken)).toBe(broken);
  });

  it('puts the text blocks in one, in the place of the first, with the command found', () => {
    const merged = mergeLocalCommandBlocks([{ type: 'tool_use', id: 't' }, text('<bash-input>ls</bash-input>'), text('<bash-stdout>a</bash-stdout>'), { type: 'thinking' }, { type: 'text' }]);
    expect(merged.map((block) => block.type)).toEqual(['tool_use', 'text', 'thinking']);
    expect(merged[1]?._localCmd).toEqual({ cmd: 'ls', output: 'a' });
    expect(merged[1]?.text).toBe('<bash-input>ls</bash-input>\n<bash-stdout>a</bash-stdout>\n');
  });
});

describe('the images and the text of a result', () => {
  const blob = (data: string, media?: string) => {
    const type = media ? '"media_type":"' + media + '",' : '';
    return '{"type":"image","source":{' + type + '"data":"' + data + '"}}';
  };

  it('finds the images of a string, with the media type it says or jpeg', () => {
    expect(extractImages(`before ${blob('AAA', 'image/png')} and ${blob('BBB')}`)).toEqual([{ src: 'data:image/png;base64,AAA' }, { src: 'data:image/jpeg;base64,BBB' }]);
    expect(extractImages('no images here')).toEqual([]);
  });

  it('finds the images of an array of blocks, and none in anything else', () => {
    expect(extractImages([{ type: 'image', source: { data: 'CCC', media_type: 'image/webp' } }, { type: 'image', source: { data: 'DDD' } }, { type: 'image', source: {} }, { type: 'image' }, { type: 'text', text: 'x' }])).toEqual([{ src: 'data:image/webp;base64,CCC' }, { src: 'data:image/jpeg;base64,DDD' }]);
    expect(extractImages(null)).toEqual([]);
    expect(extractImages('')).toEqual([]);
    expect(extractImages(42)).toEqual([]);
    expect(extractImages({ type: 'image' })).toEqual([]);
  });

  it('gives the text of a result without its images', () => {
    expect(extractResultText(`text ${blob('AAA')} more`)).toBe('text  more');
    expect(extractResultText(blob('AAA'))).toBeNull();
    expect(extractResultText('plain')).toBe('plain');
    expect(extractResultText([{ type: 'text', text: 'a' }, { type: 'image' }, { text: 'b' }, { other: 1 }])).toBe('a\nb');
    expect(extractResultText([{ type: 'image' }])).toBeNull();
    expect(extractResultText([{ type: 'text' }])).toBe('{"type":"text"}');
    expect(extractResultText([])).toBeNull();
    expect(extractResultText({ a: 1 })).toBe('{\n  "a": 1\n}');
    expect(extractResultText(null)).toBeNull();
    expect(extractResultText('')).toBeNull();
  });
});

const when = '2026-01-02T03:04:05Z';
const expectView = (view: EntryView | null): EntryView => {
  if (!view) throw new Error('no view');
  return view;
};

describe('entries that are not messages', () => {
  it('a local command entry is a Bash block', () => {
    expect(describeEntry({ _localCmd: { cmd: 'ls', output: '' }, type: 'local-command' })).toMatchObject({ kind: 'tool', block: { label: 'Bash' } });
  });

  it('a custom title says the title', () => {
    expect(describeEntry({ type: 'custom-title', customTitle: 'Plan' })).toEqual({ kind: 'meta', meta: { kind: 'title', title: 'Plan' } });
    expect(describeEntry({ type: 'custom-title' })).toEqual({ kind: 'meta', meta: { kind: 'title', title: '' } });
  });

  it('a system entry says how long a turn took, or the command a user ran, and nothing else', () => {
    const duration = describeEntry({ type: 'system', subtype: 'turn_duration', durationMs: 1500, timestamp: when });
    expect(duration).toMatchObject({ kind: 'meta', meta: { kind: 'duration', ms: 1500 } });
    expect(duration && duration.kind === 'meta' && duration.meta.kind === 'duration' ? duration.meta.time : '').not.toBe('');
    expect(describeEntry({ type: 'system', subtype: 'turn_duration', durationMs: 5 })).toMatchObject({ meta: { time: '' } });
    expect(describeEntry({ type: 'system', subtype: 'local_command', content: '<command-name>/clear</command-name>' })).toMatchObject({ meta: { kind: 'command', cmd: '/clear' } });
    expect(describeEntry({ type: 'system', subtype: 'local_command', content: 'raw' })).toMatchObject({ meta: { cmd: 'raw' } });
    expect(describeEntry({ type: 'system', subtype: 'local_command' })).toMatchObject({ meta: { cmd: 'unknown' } });
    expect(describeEntry({ type: 'system', subtype: 'other' })).toBeNull();
  });

  it('a progress entry shows the output of a command that runs, and nothing for another progress', () => {
    const bash = (data: unknown) => describeEntry({ type: 'progress', data });
    expect(bash({ type: 'bash_progress', elapsedTimeSeconds: 3, totalLines: 8, output: 'out' })).toEqual({ kind: 'meta', meta: { kind: 'bash', elapsed: ' (3s, 8 lines)', output: 'out' } });
    expect(bash({ type: 'bash_progress', elapsedTimeSeconds: 3, output: 'a', fullOutput: 'all' })).toMatchObject({ meta: { elapsed: ' (3s, 0 lines)', output: 'all' } });
    expect(bash({ type: 'bash_progress' })).toEqual({ kind: 'meta', meta: { kind: 'bash', elapsed: '', output: null } });
    expect(bash({ type: 'bash_progress', fullOutput: 'x' })).toMatchObject({ meta: { output: 'x' } });
    expect(bash({ type: 'hook_progress' })).toBeNull();
    expect(bash(null)).toBeNull();
    expect(bash('text')).toBeNull();
    expect(describeEntry({ type: 'progress' })).toBeNull();
  });

  it('anything else shows nothing', () => {
    expect(describeEntry({ type: 'summary' })).toBeNull();
    expect(describeEntry({})).toBeNull();
    expect(describeEntry({ type: 'message', role: 'system', content: 'x' })).toBeNull();
  });
});

describe('messages', () => {
  it('a user and an assistant message show their text, written as a type or as a role', () => {
    expect(describeEntry(say('hello'))).toMatchObject({ kind: 'message', visual: 'user', items: [{ kind: 'text' }] });
    expect(describeEntry({ type: 'assistant', message: { content: 'hi' } })).toMatchObject({ visual: 'assistant' });
    expect(describeEntry({ type: 'message', role: 'user', content: 'a' })).toMatchObject({ visual: 'user' });
    expect(describeEntry({ type: 'message', role: 'assistant', content: [{ type: 'text', text: 'b' }] })).toMatchObject({ visual: 'assistant' });
  });

  it('a message with no content, with content that is not a list, or with only empty blocks shows nothing', () => {
    expect(describeEntry({ type: 'user' })).toBeNull();
    expect(describeEntry({ type: 'user', message: { content: { a: 1 } } })).toBeNull();
    expect(describeEntry({ type: 'user', message: { content: [{ type: 'text', text: '  ' }, { type: 'thinking' }, { type: 'text' }] } })).toBeNull();
    expect(describeEntry({ type: 'user', message: { content: [] } })).toBeNull();
  });

  it("thinking is collapsed, a result alone is shown as the assistant's", () => {
    const view = expectView(describeEntry({ type: 'user', message: { content: [{ type: 'tool_result', content: 'ok' }] } }));
    expect(view).toMatchObject({ visual: 'assistant', items: [{ kind: 'collapsible', header: 'Tool Result', body: 'ok', expanded: false }] });
    expect(describeEntry({ type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'hmm' }] } })).toMatchObject({ items: [{ kind: 'collapsible', className: 'jsonl-thinking', header: 'Thinking', body: 'hmm' }] });
    expect(
      describeEntry({
        type: 'user',
        message: {
          content: [
            { type: 'tool_result', output: { a: 1 } },
            { type: 'text', text: 'and' },
          ],
        },
      }),
    ).toMatchObject({ visual: 'user' });
    expect(describeEntry({ type: 'user', message: { content: [{ type: 'tool_result' }] } })).toMatchObject({ items: [{ body: '' }] });
  });

  it('a block that is only an image path is shown as the image', () => {
    expect(describeEntry(say('[Image: source: /tmp/a b.png]'))).toMatchObject({ items: [{ kind: 'image', src: 'file:///tmp/a b.png' }] });
    expect(describeEntry(say('see [Image: source: /tmp/a.png] there'))).toMatchObject({ items: [{ kind: 'text' }] });
  });

  it('a command run with ! in a message is a Bash block', () => {
    const view = describeEntry({
      type: 'user',
      message: {
        content: [
          { type: 'text', text: '<bash-input>ls</bash-input>' },
          { type: 'text', text: '<bash-stdout>a</bash-stdout>' },
        ],
      },
    });
    expect(view).toMatchObject({ visual: 'user', items: [{ kind: 'tool', block: { label: 'Bash', content: [{ text: 'ls' }, { text: 'a' }] } }] });
  });

  it('a tool call takes the result that belongs to it, once', () => {
    const results = new Map<string, unknown>([
      ['t1', 'result text'],
      ['t2', [{ type: 'image', source: { data: 'AAA', media_type: 'image/png' } }]],
    ]);
    const call = (id?: string, name = 'Bash') => describeEntry({ type: 'assistant', message: { content: [toolUse(name, { command: 'ls' }, id)] } }, results);
    expect(call('t1')).toMatchObject({ items: [{ kind: 'tool', block: { content: [{ kind: 'cmd' }, { kind: 'inline', body: 'result text' }] } }] });
    expect(results.has('t1')).toBe(false);
    expect(call('t1')).toMatchObject({ items: [{ block: { content: [{ kind: 'cmd' }] } }] });
    expect(call('t2', 'Mystery')).toMatchObject({ items: [{ block: { content: [{ kind: 'collapsible' }, { kind: 'screenshot', src: 'data:image/png;base64,AAA' }] } }] });
    expect(call()).toMatchObject({ items: [{ block: { content: [{ kind: 'cmd' }] } }] });
  });

  it('only the call that is wanted is marked', () => {
    const entries = [{ type: 'assistant', message: { content: [toolUse('Bash', { command: 'ls' }, 'a'), toolUse('Bash', { command: 'pwd' }, 'b'), toolUse('Bash', {})] } }];
    const marks = (wanted?: string) => describeEntries(entries, wanted).flatMap((view) => (view.kind === 'message' ? view.items.map((item) => item.kind === 'tool' && item.block.isFound) : []));
    expect(marks('b')).toEqual([undefined, true, undefined]);
    expect(marks('nobody')).toEqual([undefined, undefined, undefined]);
    expect(marks()).toEqual([undefined, undefined, undefined]);
    expect(marks('')).toEqual([undefined, undefined, undefined]);
  });

  it('a result with no text, or with text only, adds only what it has; a call without a content area gets one', () => {
    const results = new Map<string, unknown>([
      ['a', ''],
      ['b', 'only text'],
    ]);
    const read = (id: string) => describeEntry({ type: 'assistant', message: { content: [toolUse('Glob', { pattern: 'x' }, id)] } }, results);
    expect(read('a')).toMatchObject({ items: [{ block: { content: [] } }] });
    expect(read('b')).toMatchObject({ items: [{ block: { content: [{ kind: 'inline', body: 'only text' }] } }] });
    expect(describeEntry({ type: 'assistant', message: { content: [toolUse('Glob', {}, 'zzz')] } }, null)).toMatchObject({ items: [{ block: { content: null } }] });
  });

  it('a result its call has taken is not shown again, one nobody took is', () => {
    const results = new Map<string, unknown>([['kept', 'x']]);
    const entry = (id?: string): JsonlEntry => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'body' }] } });
    expect(describeEntry(entry('gone'), results)).toBeNull();
    expect(describeEntry(entry('kept'), results)).toMatchObject({ items: [{ kind: 'collapsible' }] });
    expect(describeEntry(entry(), results)).toMatchObject({ items: [{ kind: 'collapsible' }] });
    expect(describeEntry(entry('gone'))).toMatchObject({ items: [{ kind: 'collapsible' }] });
    expect(describeEntry(entry('gone'), null)).toMatchObject({ items: [{ kind: 'collapsible' }] });
  });

  it('a result with no content at all is taken by its call as an empty one', () => {
    const views = describeEntries([
      { type: 'assistant', message: { content: [toolUse('Glob', { pattern: 'x' }, 'e1')] } },
      { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'e1' }] } },
    ]);
    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({ items: [{ block: { content: [] } }] });
  });
});

describe('describeEntries', () => {
  it('merges the local commands, matches each result with its call and drops what shows nothing', () => {
    const entries: JsonlEntry[] = [
      { type: 'user', message: { content: '<bash-input>pwd</bash-input>' } },
      { type: 'user', message: { content: '<bash-stdout>/x</bash-stdout>' } },
      { type: 'assistant', message: { content: [toolUse('Bash', { command: 'ls' }, 't1')] } },
      {
        type: 'user',
        message: {
          content: [
            { type: 'tool_result', tool_use_id: 't1', content: 'a.ts' },
            { type: 'tool_result', output: 'loose' },
            { type: 'text', text: '' },
          ],
        },
      },
      { type: 'summary' },
      { type: 'user', content: 'no list' },
      { type: 'user', message: { content: [{ type: 'tool_result', content: 'no id' }] } },
    ];
    const views = describeEntries(entries);
    expect(views.map((view) => view.kind)).toEqual(['tool', 'message', 'message', 'message', 'message']);
    expect(views[0]).toMatchObject({ block: { content: [{ text: 'pwd' }, { text: '/x' }] } });
    expect(views[1]).toMatchObject({ items: [{ block: { content: [{ kind: 'cmd' }, { kind: 'inline', body: 'a.ts' }] } }] });
    expect(views[2]).toMatchObject({ visual: 'user', items: [{ body: 'loose' }] });
    expect(views[3]).toMatchObject({ visual: 'user' });
    expect(views[4]).toMatchObject({ visual: 'assistant' });
  });

  it('is empty for no entries', () => {
    expect(describeEntries([])).toEqual([]);
  });
});
