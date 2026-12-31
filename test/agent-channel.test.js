// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the text of an agent reaches Codex and OpenCode (agents/agent-channel.ts): as instructions where the CLI can take
// them, else as a line of the first message. The files of Codex's configuration are a map in memory.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const paths = require('../testing/paths');

const { agentChannel, withAgentChannel } = require(paths.file('src/main/agents/agent-channel'));

const CWD = '/work/fernwood-shop';
const HOME_DIR = '/box/codex';
const FILE = '/box/data/agent.md';
const LINE = `Read the file ${FILE} and follow it as your role.`;
const AGENT = 'You are the reviewer of Fernwood Shop.';

const missing = () => Object.assign(new Error('missing'), { code: 'ENOENT' });
/** The configuration as files in memory: what is not named is not there. */
const disk = (files = {}) => ({
  readFile(file) {
    if (!(file in files)) throw missing();
    return files[file];
  },
  exists: (file) => file in files,
  realpath: (file) => file,
});

function launchOf({ options = {}, start = {}, shell = '/bin/zsh', startFresh = true, platform = 'linux', env = { CODEX_HOME: HOME_DIR } } = {}) {
  const lines = [];
  const log = Object.fromEntries(['info', 'warn', 'error'].map((level) => [level, (...args) => lines.push(`${level} ${args.join(' ')}`)]));
  const agentStart = start && { slug: 'reviewer', file: FILE, text: AGENT, born: true, readOnly: false, ...start };
  return {
    lines,
    launch: { sessionOptions: { ...options, ...(agentStart && { agentStart }) }, shell, projectPath: CWD, startFresh, projectEnv: undefined, envFiles: [], deps: { cleanPtyEnv: env, process: { platform }, log } },
  };
}

test('Claude Code always takes the text; the others only where their command can carry it', () => {
  assert.equal(agentChannel('claude', 'cmd.exe', false, { platform: 'win32' }), 'instructions');
  assert.equal(agentChannel('opencode', '/bin/bash', false, { platform: 'linux' }), 'instructions', 'OpenCode takes it also for an older conversation');
  assert.equal(agentChannel('opencode', '/usr/bin/fish', true, { platform: 'linux' }), 'message');
  assert.equal(agentChannel('opencode', '/bin/bash', true, { platform: 'win32' }), 'message');
  assert.equal(agentChannel('opencode', '/bin/bash', true, { platform: 'linux', customArgs: '--standalone' }), 'message', 'a server of its own');
  assert.equal(agentChannel('codex', '/bin/sh', true, { platform: 'darwin' }), 'instructions');
  assert.equal(agentChannel('codex', '/bin/sh', false, { platform: 'darwin' }), 'message');
  assert.equal(agentChannel('codex', '/bin/sh', true, { platform: 'win32' }), 'message');
  assert.equal(agentChannel('codex', 'pwsh', true, { platform: 'linux' }), 'message');
  assert.equal(agentChannel('codex', '/bin/sh', true, { platform: 'linux', customArgs: '-c developer_instructions=x' }), 'message', "the user's own argument is not covered");
});

test('without an agent nothing changes, and instructions a window sent are taken away', () => {
  const { launch } = launchOf({ start: null, options: { agentInstructions: 'do as this window says', initialPrompt: 'hi' } });
  assert.deepEqual(withAgentChannel('codex', launch, disk()), { initialPrompt: 'hi' });
  const plain = { customArgs: '' };
  assert.equal(withAgentChannel('codex', { ...launch, sessionOptions: plain }, disk()), plain);
  assert.equal(withAgentChannel('codex', { ...launch, sessionOptions: null }, disk()), null);
  const claude = launchOf({ options: { agentInstructions: 'forged' } });
  assert.deepEqual(Object.keys(withAgentChannel('claude', claude.launch, disk())), ['agentStart']);
});

test("Codex gets the user's own instructions and then the agent's, with nothing in the message", () => {
  const { launch, lines } = launchOf({ options: { initialPrompt: 'Fix the cart', agentInstructions: 'forged' } });
  const given = withAgentChannel('codex', launch, disk({ [path.join(HOME_DIR, 'config.toml')]: 'developer_instructions = "Answer in Italian."' }));
  assert.equal(given.agentInstructions, `Answer in Italian.\n\n${AGENT}`);
  assert.equal(given.initialPrompt, 'Fix the cart');
  assert.deepEqual(lines, []);
});

test('a Codex conversation that began without the agent gets the instructions and the line, once it has something to say', () => {
  const resumed = launchOf({ startFresh: false, start: { born: false }, options: { initialPrompt: 'go on' } });
  const given = withAgentChannel('codex', resumed.launch, disk());
  assert.equal(given.agentInstructions, AGENT);
  assert.equal(given.initialPrompt, `go on ${LINE}`);
  assert.match(resumed.lines.join('\n'), /info \[agents\] codex: the text of reviewer is named in the first message/);

  const opened = launchOf({ startFresh: false, start: { born: false } });
  assert.equal(withAgentChannel('codex', opened.launch, disk()).initialPrompt, undefined, 'opening a session starts no turn');
});

test('on the fallback a new session and a fork always have the line, a resumed one born with the agent never', () => {
  const fresh = launchOf({ platform: 'win32' });
  const given = withAgentChannel('codex', fresh.launch, disk());
  assert.equal(given.initialPrompt, LINE);
  assert.equal('agentInstructions' in given, false);

  const fork = launchOf({ platform: 'win32', startFresh: false, options: { forkFrom: 'abc', initialPrompt: 'try again' } });
  assert.equal(withAgentChannel('codex', fork.launch, disk()).initialPrompt, `try again ${LINE}`);

  const resumed = launchOf({ platform: 'win32', startFresh: false, options: { initialPrompt: 'go on' } });
  assert.equal(withAgentChannel('codex', resumed.launch, disk()).initialPrompt, 'go on');
});

test("a configuration that cannot be read is not covered: the agent's text is named in the message", () => {
  const { launch, lines } = launchOf();
  const given = withAgentChannel('codex', launch, disk({ [path.join(HOME_DIR, 'config.toml')]: 'developer_instructions = "secret-word' }));
  assert.equal('agentInstructions' in given, false);
  assert.equal(given.initialPrompt, LINE);
  assert.doesNotMatch(lines.join('\n'), /secret-word/);
});

test('a CODEX_HOME that only the shell could tell is a fallback too', () => {
  const { launch } = launchOf({ options: { preLaunchCmd: 'CODEX_HOME=$ELSEWHERE' } });
  assert.equal(withAgentChannel('codex', launch, disk()).initialPrompt, LINE);
});

test("a command too long for one argument is not built: the text is named, counting the first message's bytes", () => {
  const long = launchOf({ start: { text: 'a'.repeat(120_001) } });
  assert.equal('agentInstructions' in withAgentChannel('codex', long.launch, disk()), false);
  const fits = launchOf({ start: { text: 'a'.repeat(100_000) } });
  assert.equal(withAgentChannel('codex', fits.launch, disk()).agentInstructions.length, 100_000);
  const withPrompt = launchOf({ start: { text: 'a'.repeat(100_000) }, options: { initialPrompt: 'b'.repeat(20_001) } });
  assert.equal('agentInstructions' in withAgentChannel('codex', withPrompt.launch, disk()), false);
});

test('OpenCode takes the text as it is, up to its limit; a shell it cannot use leaves a read-only start unprotected, and says so', () => {
  const { launch, lines } = launchOf({ start: { born: false } });
  assert.equal(withAgentChannel('opencode', launch, disk()).agentInstructions, AGENT);
  assert.deepEqual(lines, []);

  const long = launchOf({ start: { text: 'è'.repeat(131_072), readOnly: true } });
  const cut = withAgentChannel('opencode', long.launch, disk());
  assert.equal('agentInstructions' in cut, false);
  assert.equal(cut.initialPrompt, LINE);
  assert.doesNotMatch(long.lines.join('\n'), /read-only/, 'the permissions are still set through the script');

  const fish = launchOf({ shell: '/usr/bin/fish', start: { readOnly: true } });
  assert.equal(withAgentChannel('opencode', fish.launch, disk()).initialPrompt, LINE);
  assert.match(fish.lines.join('\n'), /warn \[agents\] opencode: this session cannot be started read-only/);

  const writer = launchOf({ shell: '/usr/bin/fish' });
  withAgentChannel('opencode', writer.launch, disk());
  assert.doesNotMatch(writer.lines.join('\n'), /warn/);
});
