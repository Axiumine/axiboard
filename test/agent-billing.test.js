// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who pays for an agent's session (agents/billing.ts): what the Overview knows of a project, and the names the local.sh
// files of the folder set. The files are in a temporary home, and no value of a key may come back.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { createClaudeAccounts } = require(paths.file('claude-accounts'));
const { createAgentBilling } = require(paths.file('src/main/agents/billing'));

const KEY = 'made-up-key-0123456789';

function box(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-billing-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'app');
  for (const folder of [path.join(home, '.claude'), path.join(root, '.claude')]) fs.mkdirSync(folder, { recursive: true });
  const accounts = createClaudeAccounts({ home, env: {}, getSetting: () => null, setSetting: () => {} });
  const ask = async ({ shell, env = {}, cli = 'claude', login = false, codex = null } = {}) => {
    const config = path.join(home, '.claude.json');
    fs.rmSync(config, { force: true });
    if (login) fs.writeFileSync(config, JSON.stringify({ oauthAccount: { emailAddress: 'someone@example.com' } }));
    const file = path.join(home, 'local.sh');
    fs.rmSync(file, { force: true });
    if (shell !== undefined) fs.writeFileSync(file, shell);
    const billing = createAgentBilling({ env, accounts, codexAuthMode: () => codex });
    const answer = await billing({ cli, account: 'default', root, envFiles: [path.join(home, 'none.sh'), file] });
    assert.doesNotMatch(JSON.stringify(answer), new RegExp(KEY));
    return [answer.billing, answer.hasKey];
  };
  return { ask };
}

test('a login is a subscription, and a key or a token that local.sh sets changes it', async (t) => {
  const { ask } = box(t);
  assert.deepEqual(await ask({ login: true }), ['subscription', false]);
  assert.deepEqual(await ask({ login: true, shell: `export ANTHROPIC_API_KEY="${KEY}"` }), ['unknown', true], 'the CLI asks before it uses it');
  assert.deepEqual(await ask({ shell: `ANTHROPIC_API_KEY=${KEY}` }), ['usage', true]);
  assert.deepEqual(await ask({ login: true, shell: `  export   ANTHROPIC_AUTH_TOKEN='${KEY}'` }), ['usage', false]);
  for (const name of ['CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY']) assert.deepEqual(await ask({ login: true, shell: `${name}=1` }), ['unknown', false], name);
});

test('a line that sets nothing, another name or a comment changes nothing', async (t) => {
  const { ask } = box(t);
  const shell = ['ANTHROPIC_API_KEY=', 'ANTHROPIC_API_KEY=""', "ANTHROPIC_AUTH_TOKEN=''", `# ANTHROPIC_API_KEY=${KEY}`, `OTHER_KEY=${KEY}`, 'ANTHROPIC_API_KEY', ''].join('\n');
  assert.deepEqual(await ask({ login: true, shell }), ['subscription', false]);
});

test('a key of the environment is said too, and only for Claude Code', async (t) => {
  const { ask } = box(t);
  const env = { ANTHROPIC_API_KEY: KEY };
  assert.deepEqual(await ask({ env }), ['usage', true]);
  assert.deepEqual(await ask({ env, cli: 'codex', codex: 'chatgpt', shell: `ANTHROPIC_API_KEY=${KEY}` }), ['subscription', false]);
  assert.deepEqual(await ask({ env, cli: 'codex', codex: 'apikey' }), ['usage', false]);
  assert.deepEqual(await ask({ cli: 'codex' }), ['unknown', false]);
  assert.deepEqual(await ask({ env, cli: 'opencode' }), ['unknown', false]);
});
