// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What app/session-boot.ts hands to the parts it wires, asked of the app as main.ts starts it
// (testing/main-process/boot.js). Run by test/main-process-session-boot.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./boot');

/** @returns {import('../../src/main/main-types').DbModule} */
const db = () => require(h.src('db.ts'));

/**
 * What the parts are handed, as far as these scenarios ask it.
 * @typedef {object} Given
 * @property {(cli: string) => boolean} isCliEnabled
 * @property {(title: string, body: string, agentId: string) => void} notify
 * @property {() => { read: (projectId: string) => { error: string } }} planTools
 * @property {() => void} projectsChanged
 * @property {(sessionId: string) => Promise<{ path: string }>} writeCopy
 * @property {() => { sessionId: string }[]} states
 */

/** The app, with what it hands to the trials, the reviews and Ask kept instead of wired. */
async function boot(more = {}) {
  /** @type {Record<string, Given>} */
  const given = {};
  /** @param {string} name */
  const keep = (name) => (/** @type {Given} */ deps) => {
    given[name] = deps;
  };
  const stubs = {
    'app/agent-trials-wiring.wireAgentTrials': keep('trials'),
    'app/agent-quality-wiring.wireAgentQuality': keep('quality'),
    'app/agent-ask-wiring.wireAgentAsk': keep('ask'),
    'app/checks-wiring.wireChecks': keep('checks'),
    ...more,
  };
  const ctx = await h.bootMain({ before: () => db().setSetting('global', { disabledHarnesses: ['codex'] }), stubs });
  /**
   * @param {string} name
   * @param {string} key
   */
  const of = (name, key) => ctx.first(name, key).args.at(-1);
  return { ctx, given, of };
}

/**
 * A CLI that is turned off is off for every part that asks.
 * @param {(cli: string) => boolean} isCliEnabled
 */
function followsSettings(isCliEnabled) {
  assert.equal(isCliEnabled('claude'), true);
  assert.equal(isCliEnabled('codex'), false);
}

test('the agents, their packages and the check before a start read the settings and the accounts of the app', async () => {
  const { of } = await boot();
  const agents = of('createAgents', 'app/agents-wiring');
  followsSettings(agents.isCliEnabled);
  /** @type {typeof import('../../src/main/claude-accounts')} */
  const { DEFAULT_ACCOUNT } = require(h.src('claude-accounts.ts'));
  assert.deepEqual([agents.isClaudeAccount(DEFAULT_ACCOUNT), agents.isClaudeAccount('/nowhere')], [true, false]);
  assert.doesNotThrow(() => agents.schedulesChanged());
  const packages = of('registerAgentPackages', 'app/agent-package-wiring');
  followsSettings(packages.isCliEnabled);
  assert.equal(packages.codexHarness().id, 'codex');
  const preflight = of('createAgentPreflight', 'app/agent-preflight-wiring');
  followsSettings(preflight.isCliEnabled);
  assert.equal(preflight.codexHarness().id, 'codex');
  assert.equal(preflight.profile('no-such-agent'), null);
});

test('a task run from elsewhere asks the check before a start whether the shell finds its CLI', async () => {
  /** @type {unknown[][]} */
  const asked = [];
  const missingCli = async (/** @type {unknown[]} */ ...args) => {
    asked.push(args);
    return 'not found';
  };
  const { ctx } = await boot({ 'app/agent-preflight-wiring.createAgentPreflight': () => ({ check: async () => null, refusal: async () => null, missingCli }) });
  /** @type {{ missingCli: (cli: string, projectId: string, folder: string) => Promise<string | null> }} */
  const launcher = h.having(ctx.first('createSessionLauncher').args[0], 'missingCli');
  assert.equal(await launcher.missingCli('claude', 'p1', h.ROOT), 'not found');
  assert.deepEqual(asked, [['claude', 'p1', h.ROOT]]);
});

test('the trials and the reviews get the settings, the notifications and the plan', async () => {
  const { ctx, given } = await boot();
  followsSettings(given.trials.isCliEnabled);
  given.trials.notify('Done', 'from 1/2 to 2/2', 'agent-1');
  const { items } = await ctx.invoke('get-notifications', 'unread');
  assert.deepEqual(
    items.map((/** @type {{ title: string, body: string, agent?: string }} */ item) => [item.title, item.body, item.agent]),
    [['Done', 'from 1/2 to 2/2', 'agent-1']],
  );
  followsSettings(given.quality.isCliEnabled);
  assert.match(given.quality.planTools().read('no-such-project').error, /./);
  assert.doesNotThrow(() => given.quality.projectsChanged());
});

test('Ask is given the copy of a conversation, or why there is none', async () => {
  const { given } = await boot();
  assert.deepEqual(await given.ask.writeCopy('unknown'), { error: 'This session has no conversation yet.' });
  const made = await boot({
    'db.getCachedSessionInfo': () => ({ sessionId: 'old', projectPath: h.ROOT, runtime: 'claude' }),
    'transcript-reads.createTranscriptReads': () => ({ lastMessages: async () => [{ role: 'user', text: 'Hi' }] }),
  });
  const { path } = await made.given.ask.writeCopy('old');
  assert.match(require('node:fs').readFileSync(path, 'utf8'), /Hi/);
});

test('Ask, the checks and the reviews see the state of the sessions that are open', async () => {
  const { ctx, given } = await boot();
  const open = ctx.first('init', 'session-cache').args[0].activeSessions;
  assert.deepEqual([given.ask.states(), given.checks.states(), given.quality.states()], [[], [], []]);
  open.set('s1', { isPlainTerminal: false, exited: false, _cliBusy: true, projectPath: h.ROOT });
  for (const { states } of [given.ask, given.checks, given.quality])
    assert.deepEqual(
      states().map((/** @type {{ sessionId: string }} */ state) => state.sessionId),
      ['s1'],
    );
  open.delete('s1');
});
