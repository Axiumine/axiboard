// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Codex harness: the arguments of a launch, the options, forks and the MCP servers of a session.
const srcPaths = require('../testing/paths');
const { ID } = require('../testing/harness-codex-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const codex = require(srcPaths.file('harnesses/codex'));

// --- launch ---

// Every launch carries the forced [tui] overrides that make activity visible
// (see the activity tests below). They are asserted once, there; stripping them
// here keeps these assertions exact about the part each test is describing.
const FORCED_CONFIG = /^tui\.(notifications|notification_method|notification_condition|terminal_title)=/;

function argsWithoutForcedConfig(over) {
  const args = codex.buildLaunchArgs(over);
  const out = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-c' && FORCED_CONFIG.test(args[i + 1] || '')) { i++; continue; }
    out.push(args[i]);
  }
  return out;
}

test('resuming names the session id as a subcommand argument', () => {
  assert.deepEqual(argsWithoutForcedConfig({ sessionId: ID, isNew: false, options: {} }), ['resume', ID]);
});

test('forking uses the fork subcommand against the source session', () => {
  assert.deepEqual(argsWithoutForcedConfig({ sessionId: 'new', isNew: true, options: { forkFrom: ID } }), ['fork', ID]);
});

test('a new session passes no id — codex will not accept a pre-assigned one', () => {
  assert.deepEqual(argsWithoutForcedConfig({ sessionId: ID, isNew: true, options: {} }), []);
});

test("Claude-only options are ignored, not translated", () => {
  // These reach every harness because the renderer sends one options bag. codex
  // has no equivalent flags, and an unknown flag would fail the launch outright.
  const args = argsWithoutForcedConfig({
    sessionId: ID, isNew: false,
    options: { permissionMode: 'plan', worktree: true, worktreeName: 'wt', chrome: true,
      appendSystemPrompt: 'hi', mcpEmulation: true },
  });
  assert.deepEqual(args, ['resume', ID]);
});

test('enumerated options are validated against what the CLI accepts', () => {
  // Stored settings outlive the codex version that understood them, and they
  // reach a shell command line — neither a stale nor a hostile value may pass.
  for (const bad of ['--dangerously-bypass-approvals-and-sandbox', 'full-access', '', null, 'x; rm -rf /']) {
    assert.deepEqual(
      argsWithoutForcedConfig({ sessionId: ID, isNew: false, options: { codexSandbox: bad, codexApproval: bad } }),
      ['resume', ID], String(bad)
    );
  }
  assert.deepEqual(
    argsWithoutForcedConfig({ sessionId: ID, isNew: false,
      options: { codexSandbox: 'workspace-write', codexApproval: 'never' } }),
    ['resume', ID, '--sandbox', 'workspace-write', '--ask-for-approval', 'never']
  );
});

test('skipping permissions replaces the sandbox and approval flags', () => {
  // Passing both a bypass and a sandbox policy is contradictory.
  const args = argsWithoutForcedConfig({
    sessionId: ID, isNew: false,
    options: { dangerouslySkipPermissions: true, codexSandbox: 'read-only', codexApproval: 'never' },
  });
  assert.deepEqual(args, ['resume', ID, '--dangerously-bypass-approvals-and-sandbox']);
});

test('addDirs splits and trims the same way Claude does, when the sandbox can take them', () => {
  assert.deepEqual(
    argsWithoutForcedConfig({ sessionId: ID, isNew: false, options: { codexSandbox: 'workspace-write', addDirs: ' /one , , /two ' } }),
    ['resume', ID, '--sandbox', 'workspace-write', '--add-dir', '/one', '--add-dir', '/two']
  );
  assert.deepEqual(
    argsWithoutForcedConfig({ sessionId: ID, isNew: false, options: { codexSandbox: 'danger-full-access', addDirs: '/one' } }),
    ['resume', ID, '--sandbox', 'danger-full-access', '--add-dir', '/one']
  );
});

test('addDirs are dropped when codex would refuse them', () => {
  // Codex exits with "effective permissions do not allow additional writable
  // roots" for --add-dir under read-only, which is also its default.
  assert.deepEqual(argsWithoutForcedConfig({ sessionId: ID, isNew: false, options: { addDirs: '/one' } }), ['resume', ID]);
  assert.deepEqual(
    argsWithoutForcedConfig({ sessionId: ID, isNew: false, options: { codexSandbox: 'read-only', addDirs: '/one' } }),
    ['resume', ID, '--sandbox', 'read-only']
  );
  assert.deepEqual(
    argsWithoutForcedConfig({ sessionId: ID, isNew: false, options: { dangerouslySkipPermissions: true, addDirs: '/one' } }),
    ['resume', ID, '--dangerously-bypass-approvals-and-sandbox']
  );
});

test('every flag codex is launched with is one the CLI declares', () => {
  // Guards against a flag being invented here that codex does not have.
  const KNOWN = new Set(['--sandbox', '--ask-for-approval', '--model', '--add-dir',
    '--dangerously-bypass-approvals-and-sandbox']);
  // -c is codex's own config-override flag, verified against `codex resume --help`.
  const args = codex.buildLaunchArgs({
    sessionId: ID, isNew: false,
    options: { codexSandbox: 'read-only', codexApproval: 'on-request', codexModel: 'gpt-5', addDirs: '/x' },
  });
  for (const a of args) {
    if (a.startsWith('--')) assert.ok(KNOWN.has(a), `unknown flag ${a}`);
  }
});

test('reasoning effort goes through -c, since codex has no flag for it; anything else is dropped', () => {
  assert.deepEqual(
    argsWithoutForcedConfig({ sessionId: ID, isNew: true, options: { codexModel: 'gpt-5.5', codexEffort: 'high' } }),
    ['--model', 'gpt-5.5', '-c', 'model_reasoning_effort="high"']
  );
  // The value is parsed as TOML: a stored value must never add its own keys.
  assert.deepEqual(argsWithoutForcedConfig({ sessionId: ID, isNew: true, options: { codexEffort: 'high" model="x' } }), []);
  assert.deepEqual(argsWithoutForcedConfig({ sessionId: ID, isNew: true, options: { codexEffort: '' } }), []);
});

test("the model catalog is read from codex's own cache, and is empty when that is missing or unreadable", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-home-'));
  const previous = process.env.CODEX_HOME;
  process.env.CODEX_HOME = home;
  try {
    assert.deepEqual(codex.readModelCatalog(), []);
    fs.writeFileSync(path.join(home, 'models_cache.json'), '{not json');
    assert.deepEqual(codex.readModelCatalog(), []);
    fs.writeFileSync(path.join(home, 'models_cache.json'), JSON.stringify({ models: [
      { slug: 'gpt-5.5', display_name: 'GPT-5.5', visibility: 'list', default_reasoning_level: 'medium',
        supported_reasoning_levels: [{ effort: 'low', description: 'Fast' }, { effort: 'xhigh' }] },
      { slug: 'hidden-one', visibility: 'hide', supported_reasoning_levels: ['high'] },
      { display_name: 'No slug' },
    ] }));
    assert.deepEqual(codex.readModelCatalog(), [
      { slug: 'gpt-5.5', label: 'GPT-5.5', efforts: ['low', 'xhigh'], defaultEffort: 'medium', visible: true },
      { slug: 'hidden-one', label: 'hidden-one', efforts: ['high'], defaultEffort: null, visible: false },
    ]);
  } finally {
    if (previous === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = previous;
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('a codex fork is matched by its parent, not the inherited tag', () => {
  // `codex fork` copies the originator from the thread it forks, so a fork we
  // launched carries the tag of whichever launch created its PARENT. Matching
  // on the tag there fails outright — this is the bug that left a forked
  // session showing twice in the sidebar.
  const parentsTag = codex.originatorTag('6cbe58fa-835d-4b02-8a9c-80cb425995bf');
  const ourTag = codex.originatorTag('d1d86b61-17a7-404e-9633-d1b9feb032be');
  const at = Date.parse('2026-08-28T07:44:57Z');
  const sig = {
    sessionId: '01a048d4-c2c6-74d1-af73-000000000000',
    originator: parentsTag,
    forkedFrom: '01a04413-6dfd-7a21-a862-2af7d8b02f33',
    cwd: '/p', startedAt: '2026-08-28T07:44:58Z', isSubagent: false,
  };
  assert.notEqual(sig.originator, ourTag, 'the fork does not carry our tag');
  assert.equal(codex.matchesLaunch(sig, { tag: ourTag, forkFrom: sig.forkedFrom, projectPath: '/p', spawnedAt: at }), true);
  assert.equal(codex.matchesLaunch(sig, { tag: ourTag, forkFrom: 'a-different-parent', projectPath: '/p', spawnedAt: at }), false);
  // And an existing fork of the same parent, from before this launch, is not taken.
  assert.equal(codex.matchesLaunch({ ...sig, startedAt: '2026-08-01T00:00:00Z' },
    { tag: ourTag, forkFrom: sig.forkedFrom, projectPath: '/p', spawnedAt: at }), false);
});

test('MCP servers for one session become -c overrides with TOML values, and odd names are left out', () => {
  const codexHarness = require(srcPaths.file('harnesses/codex'));
  const args = codexHarness.buildLaunchArgs({ sessionId: 'x', isNew: true, options: { mcpServers: [
    { name: 'codebase-memory-mcp', command: '/opt/cbm/codebase-memory-mcp', args: ['--tool-profile=scout'] },
    { name: 'bad name]', command: '/x' },
    { name: 'empty', command: '' },
  ] } });
  const overrides = args.filter((a, i) => args[i - 1] === '-c' && a.startsWith('mcp_servers.'));
  assert.deepEqual(overrides, [
    'mcp_servers.codebase-memory-mcp.command="/opt/cbm/codebase-memory-mcp"',
    'mcp_servers.codebase-memory-mcp.args=["--tool-profile=scout"]',
  ]);
});

test('an MCP server with a URL gets its address, the variable with its token, its timeout and its approval mode', () => {
  const codexHarness = require(srcPaths.file('harnesses/codex'));
  const overridesOf = (mcpServers, rest = {}) => codexHarness.buildLaunchArgs({ sessionId: 'x', isNew: true, options: { mcpServers }, ...rest })
    .filter((a, i, args) => args[i - 1] === '-c' && a.startsWith('mcp_servers.'));
  const axiboard = {
    name: 'axiboard', url: 'http://127.0.0.1:47000/mcp', bearerTokenEnvVar: 'AXIBOARD_MCP_TOKEN', toolTimeoutSec: 660, approvalMode: 'approve',
  };
  const graph = { name: 'codebase-memory-mcp', command: '/opt/cbm/codebase-memory-mcp', args: [] };
  const expected = [
    'mcp_servers.axiboard.url="http://127.0.0.1:47000/mcp"',
    'mcp_servers.axiboard.bearer_token_env_var="AXIBOARD_MCP_TOKEN"',
    'mcp_servers.axiboard.tool_timeout_sec=660',
    'mcp_servers.axiboard.default_tools_approval_mode="approve"',
  ];
  assert.deepEqual(overridesOf([graph, axiboard]), [
    'mcp_servers.codebase-memory-mcp.command="/opt/cbm/codebase-memory-mcp"',
    'mcp_servers.codebase-memory-mcp.args=[]',
    ...expected,
  ], 'the graph has no approval mode, and axiboard no command');
  assert.deepEqual(overridesOf([axiboard], { isNew: false }), expected, 'a resumed session');
  assert.deepEqual(overridesOf([{ name: 'plain', url: 'http://127.0.0.1:1/mcp' }]), ['mcp_servers.plain.url="http://127.0.0.1:1/mcp"']);
  assert.deepEqual(overridesOf([
    { ...axiboard, name: 'bad name]' }, { ...axiboard, url: '' }, { ...axiboard, url: 7 }, { name: 'nothing' },
  ]), [], 'odd names and servers without an address are left out');
  // Pre-approved tools are for axiboard alone.
  // Not the graph's, nor one of the user's, whatever it is called.
  for (const name of ['other', 'axiboard-mobile', 'axiboard_', 'Axiboard', 'axiboard2']) {
    assert.ok(!overridesOf([{ ...graph, approvalMode: 'approve' }, { ...axiboard, name }]).some(a => a.includes('approval')), name);
  }
  for (const approvalMode of ['auto', 'never', true, undefined]) {
    assert.deepEqual(overridesOf([{ ...axiboard, approvalMode }]), expected.slice(0, 3), String(approvalMode));
  }
});
