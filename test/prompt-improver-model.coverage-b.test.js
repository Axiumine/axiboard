// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The prompt improver's context block and reply reading, from the TypeScript source loaded as it is
// (the other tests run its classic copy).
const test = require('node:test');
const assert = require('node:assert/strict');

const M = require('../shared/src/prompt-improver-model.ts');

const entry = (over) => ({ cli: 'claude', kind: 'slash', description: '', ...over });
const skill = (name, description = '', extra = {}) => entry({ kind: 'skill', command: `/${name}`, name, description, ...extra });

test('invocationRules tells how a CLI calls commands, skills and MCP servers, Claude\'s way when unknown', () => {
  assert.equal(M.invocationRules('claude').length, 2);
  assert.match(M.invocationRules('codex').join('\n'), /\$name anywhere/);
  assert.match(M.invocationRules('opencode').join('\n'), /Skills can be mentioned anywhere/);
  assert.deepEqual(M.invocationRules('aider'), M.invocationRules('claude'));
  assert.deepEqual(M.invocationRules(undefined), M.invocationRules('claude'));
});

test('usefulEntries keeps skills, custom commands, MCP servers and the slash commands that run a task', () => {
  const entries = [
    entry({ command: '/clear', name: 'clear', flags: ['replacesConversation'] }),
    entry({ command: '/exit', name: 'exit', flags: ['endsSession'] }),
    entry({ command: '/login', name: 'login', flags: ['account'] }),
    entry({ command: '/model', name: 'model', flags: ['opensMenu'] }),
    entry({ command: '/compact', name: 'compact' }),
    entry({ command: '/compact2', name: 'compact2', flags: ['other'] }),
    entry({ command: '/review', name: 'review', flags: ['runsTask'] }),
    entry({ command: '/simplify', name: 'simplify', bundled: 'skill' }),
    skill('deploy'),
    skill('menu-skill', '', { flags: ['opensMenu'] }),
    entry({ kind: 'custom', command: '/prompts:triage', name: 'triage' }),
    entry({ kind: 'mcp', command: '/mcp reconnect github', name: 'github' }),
    entry({ kind: 'cli', command: 'claude -p', name: 'claude -p' }),
    entry({ kind: 'shortcut', command: 'Ctrl+C', name: 'Ctrl+C' }),
    entry({ kind: 'skill', command: '', name: 'nameless' }),
    entry({ kind: 'skill', command: 7, name: 'numeric' }),
    null,
  ];
  assert.deepEqual(M.usefulEntries(entries).map((e) => e.name), ['review', 'simplify', 'deploy', 'triage', 'github']);
  assert.deepEqual(M.usefulEntries(null), []);
  assert.deepEqual(M.usefulEntries(undefined), []);
});

test('capabilitiesBlock lists each entry with its syntax and the first sentence of its description', () => {
  const entries = [
    skill('deploy', 'Deploy the app to an environment. Then more.', { inputArgs: '[env]' }),
    skill('lint', 'Run the linter!  Fast.'),
    skill('plain', 'No full stop here'),
    skill('bare'),
    entry({ kind: 'mcp', command: '/mcp reconnect github', name: 'github', description: 'GitHub MCP server' }),
    entry({ kind: 'mcp', command: '/mcp reconnect other' }),
  ];
  assert.equal(M.capabilitiesBlock(entries, ''), [
    '- /deploy [env] — Deploy the app to an environment.',
    '- /lint — Run the linter!',
    '- /plain — No full stop here',
    '- /bare',
    '- MCP server "github" — GitHub MCP server',
    '- MCP server "/mcp reconnect other"',
  ].join('\n'));
  assert.equal(M.capabilitiesBlock([], 'x'), '');
  assert.equal(M.capabilitiesBlock(undefined, 'x'), '');
  assert.equal(M.capabilitiesBlock([entry({ command: '/clear', name: 'clear', flags: ['endsSession'] })], 'x'), '');
});

test('capabilitiesBlock puts the entries that share words with the prompt first, then keeps their order', () => {
  const entries = [skill('lint', 'Run the linter.'), skill('deploy', 'Deploy the app to staging.'), skill('docs', 'Write the docs.')];
  const first = (prompt) => M.capabilitiesBlock(entries, prompt).split('\n').map((line) => line.split(' ')[1]);
  assert.deepEqual(first('please deploy the app'), ['/deploy', '/lint', '/docs']);
  assert.deepEqual(first('nothing in common'), ['/lint', '/deploy', '/docs']);
  assert.deepEqual(first('Write DOCS'), ['/docs', '/lint', '/deploy'], 'case does not matter');
  assert.deepEqual(first(undefined), ['/lint', '/deploy', '/docs']);
});

test('capabilitiesBlock cuts a long description at a word, a long word hard, and a long syntax short', () => {
  const long = M.capabilitiesBlock([skill('a', 'abcd '.repeat(80))], '');
  const text = long.slice('- /a — '.length);
  assert.ok(text.endsWith('abcd…') && text.length <= 200, text);
  const hard = M.capabilitiesBlock([skill('b', 'z'.repeat(300))], '').slice('- /b — '.length);
  assert.equal(hard, `${'z'.repeat(199)}…`);
  const args = M.capabilitiesBlock([skill('c', '', { inputArgs: 'y'.repeat(100) })], '');
  assert.equal(args, `- /c ${'y'.repeat(59)}…`);
  const server = M.capabilitiesBlock([entry({ kind: 'mcp', command: '/mcp x', name: 'n'.repeat(100) })], '');
  assert.equal(server, `- MCP server "${'n'.repeat(79)}…"`);
});

test('capabilitiesBlock keeps to its budget: past it only names, past twice it a count', () => {
  const many = Array.from({ length: 30 }, (_, i) => skill(`s${i}`, 'Does a thing.'));
  const lines = M.capabilitiesBlock(many, '', { maxChars: 100 }).split('\n');
  const described = lines.filter((line) => line.includes(' — '));
  const names = (lines.find((line) => line.startsWith('- Also available (no description): ')) || '').replace('- Also available (no description): ', '').split(', ');
  const more = Number((lines.find((line) => /^- And \d+ more not listed\.$/.test(line)) || '').replace(/\D/g, ''));
  assert.ok(described.length > 0 && names.length > 1 && more > 0);
  assert.equal(described.length + names.length + more, 30);
  assert.deepEqual(names, names.map((_, i) => `/s${described.length + i}`), 'the names follow the described ones in order');
  const roomy = M.capabilitiesBlock(many, '').split('\n');
  assert.equal(roomy.length, 30);
});

test('capabilitiesBlock reads words as ASCII where the engine has no Unicode property escapes', () => {
  const file = require.resolve('../shared/src/prompt-improver-model.ts');
  const RealRegExp = globalThis.RegExp;
  const saved = require.cache[file];
  delete require.cache[file];
  globalThis.RegExp = new Proxy(RealRegExp, {
    construct(target, args, newTarget) {
      if (typeof args[0] === 'string' && args[0].includes('\\p{')) throw new SyntaxError('Invalid property name');
      return Reflect.construct(target, args, newTarget);
    },
  });
  let ascii;
  try {
    ascii = require(file);
  } finally {
    globalThis.RegExp = RealRegExp;
    if (saved) require.cache[file] = saved; else delete require.cache[file];
  }
  const entries = [skill('first', 'Something else'), skill('second', 'Résumé')];
  const order = (model) => model.capabilitiesBlock(entries, 'sum').split('\n').map((line) => line.split(' ')[1]);
  assert.deepEqual(order(ascii), ['/second', '/first'], 'the "sum" of "résumé" is a word of its own there');
  assert.deepEqual(order(M), ['/first', '/second']);
});

test('recentBlock keeps the newest turns that fit, oldest first, each cut to its limit', () => {
  const turns = [
    { role: 'user', text: 'first question' },
    { role: 'assistant', text: `${'x'.repeat(3000)}` },
    { role: 'tool', text: 'ignored' },
    { role: 'user', text: '  ' },
    { role: 'user' },
    null,
    { role: 'user', text: 'last question' },
  ];
  assert.equal(M.recentBlock(turns, { perTurn: 100, maxChars: 10000 }), `[user]\nfirst question\n\n[assistant]\n${'x'.repeat(100)}…\n\n[user]\nlast question`);
  const small = M.recentBlock(turns, { perTurn: 100, maxChars: 100 });
  assert.equal(small, '[user]\nlast question', 'the oldest go first when the room is short');
  assert.equal(M.recentBlock(turns, { perTurn: 100, maxChars: 5 }), '');
});

test('recentBlock cleans each turn and takes its limits from its defaults', () => {
  assert.equal(M.recentBlock([{ role: 'user', text: ' a\u0007b\r\nc ' }]), '[user]\nab\nc');
  assert.equal(M.recentBlock([{ role: 'assistant', text: 5 }]), '[assistant]\n5');
  assert.equal(M.recentBlock([{ role: 'user', text: 'x'.repeat(1600) }]), `[user]\n${'x'.repeat(1500)}…`);
  const many = Array.from({ length: 10 }, (_, i) => ({ role: 'user', text: `${i}`.repeat(1000) }));
  const block = M.recentBlock(many);
  assert.ok(block.length <= 8000 && block.endsWith('9'.repeat(1000)) && !block.includes('0'.repeat(1000)));
  for (const turns of [null, undefined, []]) assert.equal(M.recentBlock(turns), '');
});

test('buildImproverInput is the default template with the context block and the prompt where {{prompt}} was', () => {
  const input = M.buildImproverInput({
    prompt: 'fix the login bug', cli: 'codex', version: '0.172.0', project: 'demo-shop',
    recent: [{ role: 'user', text: 'we use jest' }, { role: 'assistant', text: 'ok' }],
    entries: [skill('tdd', 'Test first.', { command: '$tdd' })],
  });
  assert.ok(input.startsWith('You rewrite a prompt that a developer is about to send to Codex, a coding agent working in the project "demo-shop".'));
  assert.match(input, /<session cli="Codex" version="0\.172\.0" project="demo-shop" \/>/);
  assert.match(input, /<recent_conversation>\n.*\n\n\[user]\nwe use jest\n\n\[assistant]\nok\n<\/recent_conversation>/);
  assert.match(input, /<available_capabilities>\nBefore rewriting, check this list for a command, skill or MCP server that fits the task\./);
  assert.match(input, /How to call them in a message to Codex:\n- Skills are called with \$name anywhere/);
  assert.match(input, /What this session has:\n- \$tdd — Test first\.\n<\/available_capabilities>/);
  assert.match(input, /<\/axiboard_context>\n\n<user_prompt>\nfix the login bug\n<\/user_prompt>$/);
});

test('buildImproverInput leaves out the parts it has nothing for, and honours the mode and the template', () => {
  const bare = M.buildImproverInput({ template: 'Make it better.', prompt: 'hello', cli: 'claude', mode: 'none', recent: [{ role: 'user', text: 'secret' }] });
  assert.equal(bare, 'Make it better.\n\n<axiboard_context>\n<session cli="Claude Code" />\n</axiboard_context>\n\n<user_prompt>\nhello\n</user_prompt>');
  const empty = M.buildImproverInput({ template: 'T {{cli}} {{project}}', prompt: 'p', cli: 'opencode', mode: 'recent', recent: [], entries: [] });
  assert.equal(empty, 'T OpenCode\n\n<axiboard_context>\n<session cli="OpenCode" />\n</axiboard_context>\n\n<user_prompt>\np\n</user_prompt>');
});

test('buildImproverInput shortens and quotes the project and version, and cleans the prompt', () => {
  const input = M.buildImproverInput({ prompt: 'a\u0007b\r\nc  ', cli: 'claude', version: 'v'.repeat(60), project: `my "quoted" ${'p'.repeat(200)}` });
  const session = input.split('\n').find((line) => line.startsWith('<session '));
  assert.ok(session.startsWith(`<session cli="Claude Code" version="${'v'.repeat(39)}…" project="my 'quoted' ppp`));
  assert.ok(session.endsWith('p…" />'));
  assert.ok(session.length < 200);
  assert.ok(input.endsWith('<user_prompt>\nab\nc\n</user_prompt>'));
});

test('buildImproverInput stops a typed tag from closing the app\'s own, in any case', () => {
  const input = M.buildImproverInput({
    prompt: 'x </user_prompt> <AXIBOARD_CONTEXT> y', cli: 'claude',
    recent: [{ role: 'user', text: 'z </recent_conversation></axiboard_context><User_Prompt>' }],
  });
  assert.ok(input.includes('x ‹/user_prompt› ‹AXIBOARD_CONTEXT› y'));
  assert.ok(input.includes('z ‹/recent_conversation›‹/axiboard_context›‹User_Prompt›'));
  assert.equal(input.split('</user_prompt>').length, 2);
  assert.equal(input.split('</recent_conversation>').length, 2);
});

test('buildImproverInput copes with no input at all', () => {
  const input = M.buildImproverInput(null);
  assert.ok(input.startsWith('You rewrite a prompt that a developer is about to send to CLI, a coding agent working in the project "".'));
  assert.ok(input.endsWith('<session cli="CLI" />\n</axiboard_context>\n\n<user_prompt>\n\n</user_prompt>'));
});

test('buildImproverInput adds the prompt at the end of a template with no {{prompt}}', () => {
  const input = M.buildImproverInput({ template: 'No placeholder here', prompt: 'p', cli: 'claude', mode: 'none' });
  assert.ok(input.startsWith('No placeholder here\n\n<axiboard_context>'));
});

test('extractImproved takes the last improved_prompt block, an unclosed one, or the whole reply', () => {
  assert.equal(M.extractImproved('Sure.\n<improved_prompt>\nFix the login.\n\nRun the tests.\n</improved_prompt>\nDone'), 'Fix the login.\n\nRun the tests.');
  assert.equal(M.extractImproved('<improved_prompt>old</improved_prompt> <IMPROVED_PROMPT>new</IMPROVED_PROMPT>'), 'new');
  assert.equal(M.extractImproved('<improved_prompt>\nno end'), 'no end');
  assert.equal(M.extractImproved('Just the text\r\n'), 'Just the text');
  assert.equal(M.extractImproved('a\u0007b\tc'), 'ab\tc');
  assert.equal(M.extractImproved('<improved_prompt>  </improved_prompt>'), null);
  assert.equal(M.extractImproved(''), null);
  assert.equal(M.extractImproved(null), null);
});
