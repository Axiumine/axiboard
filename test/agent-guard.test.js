// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { spawnEnv } = require('../testing/spawn-env');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function run(input, args = []) {
  const script = srcPaths.file('agent-guard.js');
  const result = spawnSync(process.execPath, [script, ...args], {
    input,
    encoding: 'utf8',
    env: spawnEnv({ ELECTRON_RUN_AS_NODE: '1' }),
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  return result.stdout;
}

const bash = (command) => JSON.stringify({ tool_name: 'Bash', tool_input: { command } });

test('denies a matching Bash command using the Claude hook response', () => {
  const { hookSpecificOutput } = JSON.parse(run(bash('git reset --hard')));
  assert.deepEqual(hookSpecificOutput, {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: 'Axiboard holds this command in sessions started by sessions: git +reset',
  });
});

const powershell = (command) => JSON.stringify({ tool_name: 'PowerShell', tool_input: { command } });

test('denies a PowerShell command by the rules of its shell, in any case, and after a byte order mark', () => {
  for (const input of [powershell('REMOVE-ITEM build -recurse'), '\uFEFF' + powershell('git reset --hard')]) {
    assert.equal(JSON.parse(run(input)).hookSpecificOutput.permissionDecision, 'deny', input);
  }
  assert.equal(run(powershell('Remove-Item a.txt -Force')), '');
  assert.equal(run(bash('REMOVE-ITEM build -recurse')), '', 'the same words in Bash are not a command of its rules');
  assert.equal(run('{"tool_name":"PowerShell","tool_input":{}}'), '');
});

test('ignores other tools, allowed commands, and malformed input', () => {
  for (const input of ['{"tool_name":"Read"}', 'not JSON', 'null', '{"tool_name":"Bash"}', bash('git status')]) {
    assert.equal(run(input), '');
  }
});

test('reads the supplied rules file in place of the defaults', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-rules-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'forbid.txt');
  fs.writeFileSync(file, 'example +command');
  assert.equal(run(bash('git reset --hard'), [file]), '');
  assert.equal(JSON.parse(run(bash('example command'), [file])).hookSpecificOutput.permissionDecision, 'deny');
});

test('a rule that is not a regular expression is skipped: the others hold, and other commands pass', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-rules-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'forbid.txt');
  fs.writeFileSync(file, '[\ngit +reset\n!(');
  assert.equal(run(bash('git status'), [file]), '');
  assert.equal(JSON.parse(run(bash('git reset --hard'), [file])).hookSpecificOutput.permissionDecisionReason, 'Axiboard holds this command in sessions started by sessions: git +reset');
  fs.writeFileSync(file, '[');
  assert.equal(run(bash('git status'), [file]), '', 'a file with no rule that compiles holds nothing');
});

test('a command written so that a rule takes too long over it is held, and not let through', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-rules-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'forbid.txt');
  fs.writeFileSync(file, '(a+)+$');
  const started = Date.now();
  const { hookSpecificOutput } = JSON.parse(run(bash(`${'a'.repeat(60)}b`), [file]));
  assert.equal(hookSpecificOutput.permissionDecision, 'deny');
  assert.match(hookSpecificOutput.permissionDecisionReason, /could not read this command in time/);
  assert.ok(Date.now() - started < 30_000, 'long before Claude Code stops waiting');
});

test('denies Bash and PowerShell without disclosing diagnostics when the rules cannot be loaded', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-rules-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const file of [path.join(dir, 'missing.txt'), dir]) {
    const input = bash('git status');
    assert.deepEqual(JSON.parse(run(input, [file])), {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: 'Axiboard could not load the command rules for this session.',
      },
    });
    assert.equal(run(powershell('Get-ChildItem'), [file]), run(input, [file]));
    assert.equal(run('invalid input', [file]), '');
  }
});
