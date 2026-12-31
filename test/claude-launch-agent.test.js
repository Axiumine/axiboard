// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Claude Code's command line for an agent's session (src/main/harnesses/claude-launch.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const claude = require(paths.file('harnesses/claude'));

const argsFor = (options, over = {}) => claude.buildLaunchArgs({ sessionId: 'abc', isNew: false, options, ...over });
const agent = (over = {}) => ({ file: '/data/agent-context/abc.md', pluginDir: null, readOnly: false, ...over });

test('a resume is given the agent’s text again, and its skills when it has some', () => {
  assert.deepEqual(argsFor({ agentStart: agent() }), ['--resume', 'abc', '--append-system-prompt-file', '/data/agent-context/abc.md']);
  const withSkills = argsFor({ agentStart: agent({ pluginDir: '/data/agent-skills/a' }) });
  assert.deepEqual(withSkills.slice(-2), ['--plugin-dir', '/data/agent-skills/a']);
});

test('the files of the agent’s skills are read with no question, beside what the user allows, before the session selector', () => {
  const pluginDir = '/data/agent-skills/a/1f';
  assert.deepEqual(argsFor({ agentStart: agent({ pluginDir }) }).slice(0, 3), ['--allowedTools', 'Read(//data/agent-skills/a/1f/**)', '--resume']);
  assert.deepEqual(argsFor({ allowedTools: 'Bash(git log:*)', agentStart: agent({ pluginDir }) }).slice(0, 3), ['--allowedTools', 'Bash(git log:*)', 'Read(//data/agent-skills/a/1f/**)']);
  assert.equal(argsFor({ agentStart: agent({ pluginDir: 'C:\\Users\\me\\skills' }) })[1], 'Read(//c/Users/me/skills/**)');
});

test('a read-only session is given no tool that writes, before the session selector, with or without its agent', () => {
  for (const options of [{ agentStart: agent({ readOnly: true }) }, { agentReadOnly: true }]) {
    const args = argsFor(options);
    assert.deepEqual(args.slice(0, 2), ['--disallowedTools', 'Write,Edit,NotebookEdit,Bash,PowerShell']);
    assert.ok(args.indexOf('--resume') > 1);
  }
  for (const options of [{ agentStart: agent() }, { agentReadOnly: 'yes' }, undefined]) assert.equal(argsFor(options).includes('--disallowedTools'), false);
});
