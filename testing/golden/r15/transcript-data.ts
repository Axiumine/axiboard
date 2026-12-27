// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The transcript viewer's demo data (transcript.fixtures.ts): the sessions and their entries.

// --- Demo data ---

const TS = '2026-01-01T10:20:30.000Z';

export const SESSION = { sessionId: 's1', name: 'Retry the sync job', projectPath: '/work/demo', runtime: 'claude' };

export const SESSION2 = { sessionId: 's2', name: '', aiTitle: 'Second one', projectPath: '/work/demo', runtime: 'claude' };

const PNG = 'iVBORw0KGgo=';

export const entry = (type: string, content: unknown, extra: object = {}) => ({ type, message: { content }, timestamp: TS, ...extra });

/** A little of everything a transcript holds. */
export const RICH_ENTRIES: unknown[] = [
  entry('user', 'Please add a retry to the <sync> job.\nKeep it small.'),
  entry(
    'assistant',
    [
      { type: 'thinking', thinking: 'The retry should back off.\nTwo tries is enough.' },
      { type: 'text', text: 'I will read **the job** first. Use `retry()` here: <note>not html</note>\n\n```js\nconst a = "<b>";\n```' },
      { type: 'tool_use', id: 't-read', name: 'Read', input: { file_path: '/home/demo/app/src/jobs/sync.js', offset: 10, limit: 20 } },
      { type: 'tool_use', id: 't-read2', name: 'Read', input: { file_path: 'README.md', offset: 5 } },
      { type: 'tool_use', id: 't-edit', name: 'Edit', input: { file_path: '/home/demo/app/src/jobs/sync.js', old_string: 'run()\nend', new_string: 'retry(run)\n<end>' } },
      { type: 'tool_use', id: 't-write', name: 'Write', input: { file_path: '/home/demo/app/notes.txt', content: 'one\ntwo\nthree' } },
      { type: 'tool_use', id: 't-write-empty', name: 'Write', input: { file_path: '/home/demo/app/empty.txt', content: '' } },
      { type: 'tool_use', id: 't-bash', name: 'Bash', input: { command: 'npm test -- --run <suite>' } },
      { type: 'tool_use', id: 't-grep', name: 'Grep', input: { pattern: 'retry', path: '/home/demo/app/src' } },
      { type: 'tool_use', id: 't-grep2', name: 'Grep', input: { pattern: 'a&b' } },
      { type: 'tool_use', id: 't-glob', name: 'Glob', input: { pattern: '**/*.ts' } },
      { type: 'tool_use', id: 't-agent', name: 'Agent', input: { description: 'Survey the jobs', subagent_type: 'explorer' } },
      { type: 'tool_use', id: 't-agent2', name: 'Agent', input: { description: 'Plain' } },
    ],
    { timestamp: TS },
  ),
  entry('user', [
    { type: 'tool_result', tool_use_id: 't-read', content: 'line one\nline two' },
    { type: 'tool_result', tool_use_id: 't-edit', content: [{ type: 'text', text: 'The file was edited.' }] },
    { type: 'tool_result', tool_use_id: 't-bash', content: `ok\n{"type":"image","source":{"type":"base64","media_type":"image/png","data":"${PNG}"}}` },
    {
      type: 'tool_result',
      tool_use_id: 't-grep',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/webp', data: PNG } },
        { type: 'text', text: 'two matches' },
        { type: 'other', text: 'x' },
      ],
    },
    { type: 'tool_result', tool_use_id: 't-glob', content: { files: ['a.ts', 'b.ts'] } },
    { type: 'tool_result', tool_use_id: 't-agent', output: 'Found three jobs.' },
    { type: 'tool_result', tool_use_id: 't-write', content: '' },
    { type: 'tool_result', tool_use_id: 'orphan-1', content: 'A result without its call' },
  ]),
  entry('assistant', [
    { type: 'tool_use', id: 'm1', name: 'mcp__browser__computer', input: { action: 'click', x: 10, y: 20 } },
    { type: 'tool_use', id: 'm2', name: 'mcp__browser__computer', input: { action: 'click', selector: '#go <now>' } },
    { type: 'tool_use', id: 'm3', name: 'mcp__browser__computer', input: { action: 'type', text: 'x'.repeat(100) } },
    { type: 'tool_use', id: 'm4', name: 'mcp__browser__computer', input: { action: 'key', key: 'Enter' } },
    { type: 'tool_use', id: 'm5', name: 'mcp__browser__computer', input: { action: 'navigate', url: 'https://example.test/' + 'a'.repeat(90) } },
    { type: 'tool_use', id: 'm6', name: 'mcp__browser__computer', input: { action: 'scroll', deltaY: 5 } },
    { type: 'tool_use', id: 'm7', name: 'mcp__browser__computer', input: { action: 'scroll', direction: 'left' } },
    { type: 'tool_use', id: 'm8', name: 'mcp__browser__computer', input: { action: 'javascript_exec', text: 'document.title' } },
    { type: 'tool_use', id: 'm9', name: 'mcp__browser__computer', input: { action: 'screenshot' } },
    { type: 'tool_use', id: 'm10', name: 'mcp__browser__computer', input: { action: 'wiggle' } },
    { type: 'tool_use', id: 'x1', name: 'Mystery', input: { a: 1, nested: { b: [1, 2] } } },
    { type: 'tool_use', id: 'x2', name: 'Edit', input: { file_path: '/home/demo/x.js', old_string: 5, new_string: 6 } },
    { type: 'tool_use', name: 'NoInput' },
    { type: 'tool_use', id: 'x3' },
  ]),
  entry('user', [{ type: 'tool_result', tool_use_id: 'm9', content: [{ type: 'image', source: { type: 'base64', data: PNG } }] }]),
  entry('assistant', [{ type: 'text', text: '[Image: source: /tmp/demo shot.png]' }, { type: 'text', text: '   ' }, { type: 'text', text: '' }, { type: 'unknown_block' }]),
  // A local command, in separate entries.
  entry('user', '<local-command-caveat>Caveat: these were run by the user.</local-command-caveat>'),
  entry('user', '<bash-input>ls -la</bash-input>'),
  entry('user', '<bash-stdout>a.txt\nb.txt</bash-stdout><bash-stderr>warning</bash-stderr>'),
  // One that never gets its input.
  entry('user', '<local-command-caveat>Alone</local-command-caveat>'),
  entry('user', 'Thanks.'),
  // A local command inside one entry.
  entry('user', [
    { type: 'text', text: '<bash-input>pwd</bash-input>' },
    { type: 'text', text: '<bash-stdout>/work/demo</bash-stdout>' },
    { type: 'text', text: 'after' },
  ]),
  entry('user', [{ type: 'text', text: '<bash-input>exit 1</bash-input>' }]),
  { type: 'message', role: 'assistant', content: 'A bare message entry.', timestamp: TS },
  { type: 'message', role: 'user', content: [{ type: 'text', text: 'And a user one.' }] },
  { type: 'message', role: 'system', content: 'ignored' },
  { type: 'custom-title', customTitle: 'Retry <the> job' },
  { type: 'custom-title' },
  { type: 'system', subtype: 'turn_duration', durationMs: 450, timestamp: TS },
  { type: 'system', subtype: 'turn_duration', durationMs: 12500 },
  { type: 'system', subtype: 'local_command', content: '<command-name>/compact</command-name>', timestamp: TS },
  { type: 'system', subtype: 'local_command', content: 'plain content' },
  { type: 'system', subtype: 'local_command' },
  { type: 'system', subtype: 'other' },
  { type: 'progress', data: { type: 'bash_progress', elapsedTimeSeconds: 3, totalLines: 4, output: 'partial', fullOutput: 'the whole output\nof the command' } },
  { type: 'progress', data: { type: 'bash_progress' } },
  { type: 'progress', data: { type: 'hook_progress' } },
  { type: 'progress', data: null },
  { type: 'summary', summary: 'skipped' },
  { type: 'user' },
  { type: 'user', message: { content: [] } },
  { type: 'user', message: { content: { not: 'an array' } } },
  { type: 'assistant', message: { content: [{ type: 'text', text: '' }] } },
];

/** Entries a search finds things in, one of them inside a collapsed section. */
export const SEARCH_ENTRIES: unknown[] = [
  entry('user', 'Add a retry to the job. Retry twice.'),
  entry('assistant', [
    { type: 'thinking', thinking: 'A retry with backoff is the plan.' },
    { type: 'text', text: 'Done: the **retry** is in. <code>retry</code>' },
    { type: 'tool_use', id: 'r1', name: 'Bash', input: { command: 'npm test retry' } },
  ]),
  entry('user', [{ type: 'tool_result', tool_use_id: 'r1', content: 'retry ok' }]),
  entry('assistant', 'Nothing here but the R and the E.'),
];
