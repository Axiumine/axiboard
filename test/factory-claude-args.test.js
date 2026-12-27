// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-args.ts: the flags of a judge and of a builder, never the prompt.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { GRAPH_TOKEN_ENV, claudeArgs } = require(srcPaths.file('factory/claude-args'));

const BASE = {
  cwd: '/work',
  prompt: 'the prompt',
  model: 'opus',
  jsonSchema: '{"type":"object"}',
  maxBudgetUsd: 2,
  addDirs: [],
  env: {},
  launch: null,
  timeoutMs: 1000,
};

test('a judge reads only its working folder and the job folders (never a credential file), answers a schema and keeps no session', () => {
  assert.deepEqual(claudeArgs({ ...BASE, mode: 'judge', addDirs: ['/jobs/a', '/jobs/b'] }), [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--model',
    'opus',
    '--permission-mode',
    'dontAsk',
    '--tools',
    'Read',
    'Grep',
    'Glob',
    '--allowedTools',
    'Read(//work/**)',
    'Read(//jobs/a/**)',
    'Read(//jobs/b/**)',
    '--disallowedTools',
    'Read(~/.ssh/**)',
    'Read(~/.aws/**)',
    'Read(~/.config/gh/**)',
    'Read(~/.netrc)',
    'Read(~/.gnupg/**)',
    'Read(~/.claude/.credentials.json)',
    'Read(**/.env)',
    'Read(**/.env.*)',
    '--permission-prompts',
    'none',
    '--json-schema',
    '{"type":"object"}',
    '--max-budget-usd',
    '2',
    '--strict-mcp-config',
    '--no-session-persistence',
    '--add-dir',
    '/jobs/a',
    '--add-dir',
    '/jobs/b',
  ]);
});

test('a judge ignores the session of a builder, and takes an effort', () => {
  const args = claudeArgs({ ...BASE, mode: 'judge', effort: 'high', sessionId: 'abc', resume: 'def' });
  assert.deepEqual(args.slice(6, 8), ['--effort', 'high']);
  assert.ok(!args.includes('--session-id'));
  assert.ok(!args.includes('--resume'));
});

test('a builder edits, cannot push or call gh, and starts its conversation with an id', () => {
  assert.deepEqual(claudeArgs({ ...BASE, mode: 'builder', maxBudgetUsd: 10, sessionId: 'id-1', addDirs: ['/jobs/a'] }), [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--model',
    'opus',
    '--permission-mode',
    'bypassPermissions',
    '--disallowedTools',
    'Bash(git push:*)',
    'Bash(gh:*)',
    'Bash(git remote:*)',
    '--json-schema',
    '{"type":"object"}',
    '--max-budget-usd',
    '10',
    '--strict-mcp-config',
    '--session-id',
    'id-1',
    '--add-dir',
    '/jobs/a',
  ]);
});

test('a builder resumes an earlier conversation, never both flags, and takes an effort', () => {
  const args = claudeArgs({ ...BASE, mode: 'builder', effort: 'max', sessionId: 'id-1', resume: 'id-0' });
  assert.deepEqual(args.slice(6, 8), ['--effort', 'max']);
  assert.deepEqual(args.slice(-2), ['--resume', 'id-0']);
  assert.ok(!args.includes('--session-id'));
});

test("a builder in the sandbox writes only in its worktree, reads no credentials of the home folder and none of the user's settings", () => {
  const args = claudeArgs({ ...BASE, mode: 'builder', cwd: '/trees/001', sandbox: '{"sandbox":{}}', sessionId: 'id-1' });
  const between = (from, to) => args.slice(args.indexOf(from) + 1, args.indexOf(to));
  assert.deepEqual(between('--permission-mode', '--allowedTools'), ['dontAsk']);
  const allowed = between('--allowedTools', '--disallowedTools');
  assert.ok(allowed.includes('Bash') && allowed.includes('Edit(//trees/001/**)'));
  assert.ok(!allowed.includes('Edit') && !allowed.includes('Write'));
  const denied = between('--disallowedTools', '--setting-sources');
  assert.ok(denied.includes('Bash(git push:*)') && denied.includes('Read(~/.ssh/**)'));
  assert.ok(!denied.includes('Read(**/.env)'), 'a builder may need the environment file of its project');
  assert.deepEqual(between('--setting-sources', '--json-schema'), ['project,local', '--settings', '{"sandbox":{}}']);
  assert.ok(!args.includes('bypassPermissions'));
  assert.deepEqual(args.slice(-2), ['--session-id', 'id-1']);
  const graph = claudeArgs({ ...BASE, mode: 'builder', sandbox: '{}', graph: { url: 'http://127.0.0.1:1/mcp' } });
  assert.ok(graph.includes('mcp__codebase-memory-mcp__search_graph') && graph.includes('mcp__codebase-memory-mcp__delete_project'));
  assert.ok(graph.indexOf('mcp__codebase-memory-mcp__search_graph') < graph.indexOf('--disallowedTools'));
  assert.ok(graph.indexOf('mcp__codebase-memory-mcp__delete_project') > graph.indexOf('--disallowedTools'));
});

test('a builder with neither a session id nor a resume leaves the conversation to the CLI', () => {
  const args = claudeArgs({ ...BASE, mode: 'builder' });
  assert.ok(!args.includes('--session-id') && !args.includes('--resume'));
  assert.ok(!args.includes('--no-session-persistence'));
  assert.ok(!args.includes('the prompt'));
});

test('a judge is never given a bare Read, Grep or Glob: every allowed tool names a folder', () => {
  const args = claudeArgs({ ...BASE, mode: 'judge', addDirs: ['/jobs/a'] });
  const allowed = args.slice(args.indexOf('--allowedTools') + 1, args.indexOf('--disallowedTools'));
  assert.ok(allowed.length > 0);
  for (const rule of allowed) assert.match(rule, /^Read\(\/\/[^)]+\/\*\*\)$/);
});

test('the folders of a judge are written from the root of the file system, once each, with no trailing slash', () => {
  const args = claudeArgs({ ...BASE, mode: 'judge', cwd: '/Users/me/repo/', addDirs: ['/Users/me/repo', 'C:\\jobs\\a\\', '/Users/me/jobs/a'] });
  const allowed = args.slice(args.indexOf('--allowedTools') + 1, args.indexOf('--disallowedTools'));
  assert.deepEqual(allowed, ['Read(//Users/me/repo/**)', 'Read(//C:/jobs/a/**)', 'Read(//Users/me/jobs/a/**)']);
});

test('a builder is not limited to the three reading tools', () => {
  const args = claudeArgs({ ...BASE, mode: 'builder' });
  assert.ok(!args.includes('--tools') && !args.includes('--allowedTools'));
});

const GRAPH = { url: 'http://127.0.0.1:41234/mcp' };
// Every tool the factory's graph server offers: all of them read, and all of them are bound to the graph of the job (graph-tools.ts).
const READ_TOOLS = ['search_graph', 'trace_path', 'get_architecture', 'get_file_outline', 'check_index_coverage', 'get_code_snippet', 'search_code', 'query_graph', 'get_graph_schema'].map((tool) => `mcp__codebase-memory-mcp__${tool}`);
const WRITE_TOOLS = ['index_repository', 'delete_project', 'manage_adr', 'ingest_traces'].map((tool) => `mcp__codebase-memory-mcp__${tool}`);
const after = (args, flag) => args[args.indexOf(flag) + 1];

test('every run says --strict-mcp-config, so that no server of the user starts in a worktree and indexes it', () => {
  for (const mode of ['judge', 'builder']) {
    const args = claudeArgs({ ...BASE, mode });
    assert.equal(args.filter((arg) => arg === '--strict-mcp-config').length, 1, mode);
    assert.ok(!args.includes('--mcp-config'), `${mode}: without a graph no server is named`);
  }
});

test("with a graph the one server is the factory's own, over HTTP, and its token is a variable the CLI expands, never an argument", () => {
  for (const mode of ['judge', 'builder']) {
    const args = claudeArgs({ ...BASE, mode, graph: GRAPH, env: { AXIBOARD_GRAPH_TOKEN: 'a-secret-token' } });
    assert.equal(args.indexOf('--mcp-config'), args.indexOf('--strict-mcp-config') + 1, mode);
    assert.deepEqual(JSON.parse(after(args, '--mcp-config')), {
      mcpServers: {
        'codebase-memory-mcp': { type: 'http', url: 'http://127.0.0.1:41234/mcp', headers: { Authorization: 'Bearer ${AXIBOARD_GRAPH_TOKEN}' } },
      },
    });
    // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- a made-up value that the test looks for
    assert.ok(!args.join('\n').includes('a-secret-token'), 'the token is not in the arguments');
    assert.ok(!args.join('\n').includes('/bin/sh'), 'CBM is not started by the run');
  }
  assert.equal(GRAPH_TOKEN_ENV, 'AXIBOARD_GRAPH_TOKEN');
});

test('a judge with a graph is allowed the tools of the server by name, and not one that writes or lists the projects', () => {
  const args = claudeArgs({ ...BASE, mode: 'judge', addDirs: ['/jobs/a'], graph: GRAPH });
  const allowed = args.slice(args.indexOf('--allowedTools') + 1, args.indexOf('--disallowedTools'));
  assert.deepEqual(allowed, ['Read(//work/**)', 'Read(//jobs/a/**)', ...READ_TOOLS]);
  for (const tool of WRITE_TOOLS) assert.ok(!args.includes(tool));
  for (const tool of ['list_projects', 'compare_graphs', 'detect_changes', 'index_status']) assert.ok(!args.includes(`mcp__codebase-memory-mcp__${tool}`), tool);
  assert.deepEqual(args.slice(args.indexOf('--tools'), args.indexOf('--tools') + 4), ['--tools', 'Read', 'Grep', 'Glob']);
});

test('a builder with a graph may not index, delete or edit one, and a builder without keeps the old list', () => {
  const withGraph = claudeArgs({ ...BASE, mode: 'builder', graph: GRAPH });
  const denied = withGraph.slice(withGraph.indexOf('--disallowedTools') + 1, withGraph.indexOf('--json-schema'));
  assert.deepEqual(denied, ['Bash(git push:*)', 'Bash(gh:*)', 'Bash(git remote:*)', ...WRITE_TOOLS]);
  const without = claudeArgs({ ...BASE, mode: 'builder', graph: null });
  assert.deepEqual(without.slice(without.indexOf('--disallowedTools') + 1, without.indexOf('--json-schema')), ['Bash(git push:*)', 'Bash(gh:*)', 'Bash(git remote:*)']);
});

test('the graph flags sit before the conversation flags, so that a builder still ends with its session', () => {
  const args = claudeArgs({ ...BASE, mode: 'builder', graph: GRAPH, resume: 'id-0', addDirs: ['/jobs/a'] });
  assert.ok(args.indexOf('--mcp-config') < args.indexOf('--resume'));
  assert.deepEqual(args.slice(-4), ['--resume', 'id-0', '--add-dir', '/jobs/a']);
});
