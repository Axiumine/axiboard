// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of a project's history: the Markdown helpers, the PRD and the
// sessions (src/main/activity/history-{markdown,prd,sessions}.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const md = require(paths.file('src/main/activity/history-markdown'));
const { ownBrief, prdText } = require(paths.file('src/main/activity/history-prd'));
const { sessionText } = require(paths.file('src/main/activity/history-sessions'));

test('a text in one line: its first line, cut when it is long, with a mark when there was more', () => {
  assert.equal(md.oneLine('  hello   world \n second'), 'hello world …');
  assert.equal(md.oneLine('single'), 'single');
  assert.equal(md.oneLine(''), '');
  assert.equal(md.oneLine('x'.repeat(300)), `${'x'.repeat(199)}…`);
  assert.equal(md.oneLine('abcdef', 4), 'abc…');
});

test('code in a line takes as many backticks as it needs', () => {
  assert.equal(md.code('ls -la'), '`ls -la`');
  assert.equal(md.code('echo `date`'), '`` echo `date` ``');
  assert.equal(md.code('a ``` b'), '```` a ``` b ````');
  assert.equal(md.code('  '), '');
});

test('a table has its numbers on the right and no cell that ends it', () => {
  assert.equal(
    md.table(
      ['Tool', 'Calls'],
      [
        ['a|b', '3'],
        ['c', '10'],
      ],
    ),
    ['| Tool | Calls |', '|---|---:|', '| a\\|b | 3 |', '| c | 10 |'].join('\n'),
  );
});

test('a text goes under a heading: its own headings below it, but not inside code', () => {
  const text = ['# Title', 'text', '```md', '# not a heading', '```', '~~~', '## nor this', '~~~', '## Sub', '####### seven', '  # indented'].join('\n');
  assert.equal(md.demote(text, 2), ['### Title', 'text', '```md', '# not a heading', '```', '~~~', '## nor this', '~~~', '#### Sub', '####### seven', '  # indented'].join('\n'));
  assert.equal(md.demote('##### Deep', 3), '###### Deep');
  assert.equal(md.demote('\n\nplain\n\n', 1), 'plain');
});

test('an hour is written with two digits where the user is', () => {
  assert.equal(md.hourOf('2026-12-01T09:05:00.000Z'), '09:05');
  assert.equal(md.hourOf('2026-12-01T23:59:00.000Z'), '23:59');
});

test('paths are shortened to what is inside the project: with its name when it has more folders', () => {
  const one = md.shortener(['/Users/demo/app']);
  assert.equal(one('/Users/demo/app/src/a.ts and /Users/demo/other/b.ts'), 'src/a.ts and /Users/demo/other/b.ts');
  const more = md.shortener(['/Users/demo/app', '/Users/demo/app/docs']);
  assert.equal(more('/Users/demo/app/docs/a.md /Users/demo/app/src/b.ts'), 'docs/a.md app/src/b.ts');
  assert.equal(md.shortener([])('/x/y'), '/x/y');
});

test('the brief is what the user wrote, without the block Axiboard keeps', () => {
  assert.equal(ownBrief('Intro\n<!-- axiboard:managed -->\ntools\n<!-- /axiboard:managed -->\nMore'), 'Intro\nMore');
  assert.equal(ownBrief('  plain  '), 'plain');
  assert.equal(ownBrief('<!-- axiboard:managed -->x<!-- /axiboard:managed -->'), '');
});

const sources = (extra) => ({ project: 'Demo', brief: '', phases: [], todos: [], specs: [], ...extra });

test('the PRD of a project with nothing written says what is missing and nothing more', () => {
  const text = prdText(sources());
  assert.match(text, /^## PRD: Demo\n\n/);
  assert.match(text, /### Status\n\n- Requirements: 0 of 0 done \(0%\)\n- Groups: 0 of 0 done\n- Backlog: 0 open todos/);
  assert.match(text, /> Not written anywhere in Axiboard/);
  for (const part of ['Context', 'Requirements', 'Specs of the factory', 'Backlog']) assert.ok(!text.includes(`### ${part}`), part);
});

test('the PRD: the plan as requirements, the specs, the brief and the open todos', () => {
  const text = prdText(
    sources({
      brief: 'Intro\n# Goals\nBe fast\n<!-- axiboard:managed -->\nhidden\n<!-- /axiboard:managed -->',
      phases: [
        {
          title: 'Phase 1: Foundations',
          done: true,
          items: [
            { text: 'Set up CI', done: false },
            { text: 'Write docs', done: false },
          ],
        },
        {
          title: 'Fase 2 - Features',
          done: false,
          items: [
            { text: 'Login', done: true },
            { text: 'Logout', done: false },
          ],
        },
        { title: 'Everything done', done: false, items: [{ text: 'One', done: true }] },
        { title: 'Empty', done: false, items: [] },
      ],
      todos: [
        { text: 'Fix the bug', done: false },
        { text: 'Old one', done: true },
      ],
      specs: [
        { title: 'Add login', stage: 'merged', pullRequest: 'https://example.com/pr/1', text: '# Spec\nDetails' },
        { title: 'Add export', stage: 'building', text: 'Plain' },
      ],
    }),
  );
  assert.match(text, /- Requirements: 4 of 5 done \(80%\)/);
  assert.match(text, /- Groups: 2 of 4 done/);
  assert.match(text, /- Backlog: 1 open todo\n/);
  assert.match(text, /### Context\n\nIntro\n#### Goals\nBe fast/);
  assert.ok(!text.includes('hidden'));
  assert.match(text, /#### R1\. Foundations — done\n\n- \[x] \*\*R1\.1\*\* Set up CI\n- \[x] \*\*R1\.2\*\* Write docs/);
  assert.match(text, /#### R2\. Features — open\n\n- \[x] \*\*R2\.1\*\* Login\n- \[ ] \*\*R2\.2\*\* Logout/);
  assert.match(text, /#### R3\. Everything done — done/);
  assert.match(text, /#### R4\. Empty — open$/m);
  assert.match(text, /#### Add login — merged · https:\/\/example\.com\/pr\/1\n\n##### Spec\nDetails/);
  assert.match(text, /#### Add export — building\n\nPlain/);
  assert.match(text, /### Backlog\n\n- Fix the bug\n\n>/);
});

// --- Sessions ---

const action = (extra = {}) => ({ id: 1, sessionId: 's1', agent: null, at: '2026-12-01T10:00:00.000Z', tool: 'Bash', target: 'ls', state: 'ok', durationMs: 1500, ...extra });
const usageOf = (model, costUsd) => ({ model, input: 1000, output: 500, cacheRead: 0, cacheWrite: 0, responses: 2, costUsd });
const session = (extra = {}) => ({
  sessionId: 's1',
  title: '  A   spaced \n title ',
  cli: 'claude',
  startedAt: '2026-12-01T10:00:00.000Z',
  endedAt: '2026-12-01T10:30:00.000Z',
  actions: 4,
  errors: 1,
  agents: 0,
  usage: [],
  startedBy: 'you',
  firstPrompt: null,
  ...extra,
});
const every = new Set(['sessions', 'prompts', 'changes', 'timeline']);
const parts = (has = every, hasCost = true) => ({ has: (section) => has.has(section), hasCost, short: (text) => text.replace('/Users/demo/app/', '') });

test('a session: its title, who started it, its tools and how it ended', () => {
  const actions = [action(), action({ id: 2, tool: 'Read', target: 'a.ts' }), action({ id: 3, tool: 'mcp__docs__search', target: '' }), action({ id: 4, tool: 'Bash' })];
  const text = sessionText(session(), actions, parts(new Set(['sessions'])));
  assert.match(text, /^### 10:00–10:30 · Claude Code · A spaced title\n\n- Started by you\n- 4 actions \(Bash 2, Read 1, docs: search 1\) · 1 error$/);
  const alone = sessionText(session({ actions: 1, errors: 0 }), [], parts(new Set(['sessions'])));
  assert.match(alone, /- 1 action · 0 errors$/);
});

test('a session that used models and had subagents says so, unless the project shows no costs', () => {
  const used = session({ usage: [usageOf('claude-opus-4-5', 1.5), usageOf('mystery', null)], agents: 2 });
  const text = sessionText(used, [], parts(new Set(['sessions'])));
  assert.match(text, /- claude-opus-4-5, mystery · 3 k tokens · \$1\.50 and more\n/);
  assert.match(text, /2 subagents$/);
  const hidden = sessionText(used, [], parts(new Set(['sessions']), false));
  assert.ok(!hidden.includes('tokens'));
});

test('a session that went past midnight tells the day it ended', () => {
  const text = sessionText(session({ endedAt: '2026-12-02T01:15:00.000Z' }), [], parts(new Set()));
  assert.equal(text, '### 10:00 – 2026-12-02 01:15 · Claude Code · A spaced title');
});

test('a session: the first prompt as a quotation, the files changed and the commands', () => {
  const actions = [
    action({ id: 1, tool: 'Edit', target: '/Users/demo/app/src/a.ts' }),
    action({ id: 2, tool: 'Write', target: '/Users/demo/app/src/a.ts' }),
    action({ id: 3, tool: 'Edit', target: '/Users/demo/app/b.ts', state: 'error' }),
    action({ id: 4, tool: 'Edit', target: '/Users/demo/app/c.ts' }),
    action({ id: 5, tool: 'Bash', target: 'npm test', state: 'error', durationMs: 72_000 }),
    action({ id: 6, tool: 'PowerShell', target: 'dir', state: 'stopped', durationMs: null }),
    action({ id: 7, tool: 'Bash', target: '', state: 'open', durationMs: null }),
  ];
  const text = sessionText(session({ firstPrompt: 'Fix it\n\nplease' }), actions, parts(new Set(['prompts', 'changes'])));
  assert.match(text, /\*\*First prompt\*\*\n\n> Fix it\n>\n> please/);
  assert.match(text, /\*\*Files changed\*\*\n\n- `src\/a\.ts` \(2\)\n- `c\.ts`\n/);
  assert.match(text, /\*\*Commands\*\*\n\n- 10:00 `npm test` ✗ 1 min 12 s\n- 10:00 `dir` ⊘\n- 10:00 … *$/m);
  const none = sessionText(session(), [action({ tool: 'Read' })], parts(new Set(['prompts', 'changes'])));
  assert.ok(!none.includes('Files changed') && !none.includes('Commands') && !none.includes('First prompt'));
});

test('a session: the whole timeline, with what a subagent did marked', () => {
  const actions = [action({ target: 'ls' }), action({ id: 2, tool: 'Read', target: '/Users/demo/app/a.ts', agent: 'sub', state: 'stopped', durationMs: 20 })];
  const text = sessionText(session(), actions, parts(new Set(['timeline'])));
  assert.match(text, /\*\*Timeline\*\*\n\n- 10:00 Bash `ls` ✓ 2 s\n- 10:00 Read `a\.ts` ⊘ 20 ms · subagent$/);
  assert.equal(sessionText(session(), [], parts(new Set(['timeline']))).includes('Timeline'), false);
});
