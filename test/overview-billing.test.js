// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How each CLI is paid for in a project (src/main/overview/billing.ts, app/overview-billing.ts), and the two sources of the
// Overview that need it: what the week cost and how much of the plans is used (overview/readers/spending.ts, plan-quota.ts).
// The files are those of a home in a temporary folder, and every key in them is a made up one that must not be seen again.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { createClaudeAccounts } = require(paths.file('claude-accounts'));
const { createBilling, withBilling } = require(paths.file('src/main/overview/billing'));
const { projectBilling } = require(paths.file('src/main/app/overview-billing'));
const { claudeWindows, codexWindows, planAnswer } = require(paths.file('src/main/overview/plan-quota'));
const { costReader, quotaReader } = require(paths.file('src/main/overview/readers/spending'));

const KEY = 'made-up-key-0123456789-abcdefghij';
const NOW = Date.UTC(2026, 11, 16, 12);
const tools = { now: () => NOW };
let box;
let home;
let root;
let project;

before(() => {
  box = fs.mkdtempSync(path.join(os.tmpdir(), 'overview-billing-'));
});
after(() => fs.rmSync(box, { recursive: true, force: true }));
beforeEach(() => {
  home = fs.mkdtempSync(path.join(box, 'home-'));
  root = path.join(home, 'app');
  project = { id: 'p1', name: 'App', root, folders: [] };
  for (const folder of [path.join(home, '.claude', 'projects'), path.join(root, '.claude')]) fs.mkdirSync(folder, { recursive: true });
});

const accountsWith = (settings = {}) =>
  createClaudeAccounts({
    home,
    env: {},
    getSetting: (key) => settings[key] ?? null,
    setSetting: (key, value) => {
      settings[key] = value;
    },
  });
const write = (file, value) => fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
const FILES = { config: () => path.join(home, '.claude.json'), user: () => path.join(home, '.claude', 'settings.json'), shared: () => path.join(root, '.claude', 'settings.json'), local: () => path.join(root, '.claude', 'settings.local.json') };

/** How Claude Code is paid for with these files and this environment; the files are gone after it. */
async function claude({ env = {}, ...files } = {}) {
  for (const [name, value] of Object.entries(files)) write(FILES[name](), value);
  const billing = await createBilling({ env, accountOf: () => 'default', accounts: accountsWith(), codexAuthMode: () => null })('claude', project);
  for (const name of Object.keys(files)) fs.rmSync(FILES[name]());
  return billing;
}

const LOGIN = { oauthAccount: { emailAddress: 'someone@example.com' } };
const approved = (keys) => ({ customApiKeyResponses: { approved: keys, rejected: [] } });

test('Claude Code: a login is a plan, one of the Console is by use, and nothing to read is not known', async () => {
  assert.equal(await claude({ config: LOGIN }), 'plan');
  assert.equal(await claude({ config: { ...LOGIN, primaryApiKey: KEY } }), 'api', 'the Console leaves its key beside the account');
  assert.equal(await claude({ config: { primaryApiKey: KEY } }), 'api', 'or alone');
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_api_key -- a blank string, to test that it counts as no key
  assert.equal(await claude({ config: { ...LOGIN, primaryApiKey: ' ' } }), 'plan');
  assert.equal(await claude(), 'unknown', 'no file at all');
  assert.equal(await claude({ config: {} }), 'unknown');
  assert.equal(await claude({ env: { CLAUDE_CODE_OAUTH_TOKEN: KEY } }), 'plan', 'the token of a plan');
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_api_key -- KEY is the made-up key defined at the top of this test
  assert.equal(await claude({ env: { CLAUDE_CODE_OAUTH_TOKEN: KEY }, config: { primaryApiKey: KEY } }), 'plan');
});

test('Claude Code: a cloud and a token come before the login, wherever they are set, unless they are switched off', async () => {
  for (const name of ['CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY']) {
    for (const value of ['1', 'true', 1, true]) assert.equal(await claude({ user: { env: { [name]: value } }, config: LOGIN }), 'api', `${name}=${value}`);
    for (const value of ['0', 'false', 'No', 'OFF', '', false, null, {}]) assert.equal(await claude({ env: { [name]: '1' }, local: { env: { [name]: value } }, config: LOGIN }), 'plan', `${name}=${JSON.stringify(value)}`);
  }
  assert.equal(await claude({ env: { ANTHROPIC_AUTH_TOKEN: KEY }, config: LOGIN }), 'api');
  assert.equal(await claude({ shared: { env: { ANTHROPIC_AUTH_TOKEN: KEY } }, config: LOGIN }), 'api');
  // The project's settings come over the user's: an empty one takes it away.
  assert.equal(await claude({ user: { env: { ANTHROPIC_AUTH_TOKEN: KEY } }, shared: { env: { ANTHROPIC_AUTH_TOKEN: '' } }, config: LOGIN }), 'plan');
});

test('Claude Code: a key takes the place of a login only when the user is known to have said yes', async () => {
  const env = { ANTHROPIC_API_KEY: KEY };
  assert.equal(await claude({ env }), 'api', 'with no login there is nothing else to pay with');
  assert.equal(await claude({ env, config: LOGIN }), 'plan');
  assert.equal(await claude({ env, config: { ...LOGIN, ...approved([KEY.slice(-20)]) } }), 'api');
  assert.equal(await claude({ env, config: { ...LOGIN, ...approved(['another-key-of-before']) } }), 'plan');
  assert.equal(await claude({ env, config: { ...LOGIN, ...approved('all') } }), 'plan', 'a list that is not one');
  assert.equal(await claude({ env: { CLAUDE_CODE_OAUTH_TOKEN: KEY }, local: { apiKeyHelper: '~/bin/key.sh' }, config: LOGIN }), 'api', 'a program that gives the key comes before the plan');
});

test('a file that cannot be read makes it not known, and says nothing of what is in it', async () => {
  for (const name of Object.keys(FILES)) assert.equal(await claude({ config: LOGIN, [name]: `{"key": "${KEY}" broken` }), 'unknown', name);
});

test('Codex is a plan or by use as its login says, OpenCode says its own cost, and any other CLI is not known', async () => {
  const of = (mode) => createBilling({ env: {}, accountOf: () => 'default', accounts: accountsWith(), codexAuthMode: () => mode })('codex', project);
  assert.deepEqual(await Promise.all(['chatgpt', 'apikey', null].map(of)), ['plan', 'api', 'unknown']);
  const asked = [];
  const billingOf = async (cli) => {
    asked.push(cli);
    return cli === 'opencode' ? 'own' : 'plan';
  };
  assert.equal(await createBilling({})('opencode', project), 'own');
  assert.deepEqual(
    await withBilling(
      [
        { cli: 'claude', usd: 1 },
        { cli: 'hermes', usd: 2 },
        { cli: 'opencode', usd: 3 },
        { cli: 'claude', usd: 4 },
      ],
      billingOf,
    ),
    [
      { cli: 'claude', usd: 1, billing: 'plan' },
      { cli: 'hermes', usd: 2, billing: 'unknown' },
      { cli: 'opencode', usd: 3, billing: 'own' },
      { cli: 'claude', usd: 4, billing: 'plan' },
    ],
  );
  assert.deepEqual(asked, ['claude', 'opencode'], 'each is asked about once');
});

test('the account is the one the project chose, or the one its folder used last, and its own login decides', async () => {
  const work = path.join(home, '.claude-work');
  fs.mkdirSync(work);
  write(FILES.config(), { primaryApiKey: KEY });
  write(path.join(work, '.claude.json'), LOGIN);
  const accounts = accountsWith();
  accounts.remember(work);
  let row = { claudeConfigDir: work };
  const { accountOf, billingOf } = projectBilling({ db: { getProject: () => row }, claudeAccounts: accounts, env: {} });
  assert.deepEqual([accountOf(project), await billingOf('claude', project)], [work, 'plan']);
  row = { claudeConfigDir: null };
  assert.deepEqual([accountOf(project), await billingOf('claude', project)], ['default', 'api']);
  accounts.noteUsed(root, work);
  assert.equal(accountOf(project), work);
  row = null;
  assert.equal(accountOf(project), work, 'a project that is no longer there');
});

/** The cost of the week as the source gives it, with how each CLI is paid for. */
const cost = (costs, billings, isPartial = false) => costReader({ weekCost: () => ({ costs, isPartial }), billingOf: async (cli) => billings[cli] }).read(project, tools);

test('the cost of the week with a plan, with a key, with both and with no login', async () => {
  const claudeCost = { cli: 'claude', usd: 39.3, unpriced: [] };
  const codexCost = { cli: 'codex', usd: 12.1, unpriced: ['gpt-next'] };
  assert.deepEqual(await cost([claudeCost], { claude: 'plan' }), { value: { parts: [{ ...claudeCost, billing: 'plan' }] } });
  assert.deepEqual(await cost([claudeCost], { claude: 'api' }), { value: { parts: [{ ...claudeCost, billing: 'api' }] } });
  assert.deepEqual(
    await cost([claudeCost, codexCost], { claude: 'plan', codex: 'api' }, true),
    {
      value: {
        parts: [
          { ...claudeCost, billing: 'plan' },
          { ...codexCost, billing: 'api' },
        ],
        isPartial: true,
      },
    },
    'the two are never one number',
  );
  assert.deepEqual(await cost([claudeCost], { claude: 'unknown' }), { value: { parts: [{ ...claudeCost, billing: 'unknown' }] } });
  assert.deepEqual(await cost([], {}), { value: { parts: [] } });
});

test("with the activity or its costs off, the cost says what to turn on, and is asked from this Monday's time", async () => {
  const asked = [];
  const reader = (off) =>
    costReader({
      weekCost: (...args) => {
        asked.push(args);
        return { off };
      },
      billingOf: () => assert.fail('nobody to ask'),
    });
  const [index, costs] = await Promise.all(['index', 'cost'].map((off) => reader(off).read(project, tools)));
  assert.match(index.off, /Activity|activity/);
  assert.match(costs.off, /cost/i);
  assert.notEqual(index.off, costs.off);
  assert.equal(typeof costs.act.label, 'string');
  assert.deepEqual(asked, [
    ['p1', new Date(NOW)],
    ['p1', new Date(NOW)],
  ]);
});

test('the windows of a Claude plan: those of all the models, then those of one that was used', () => {
  const resets = '2026-12-18T10:00:00Z';
  const limits = [
    { kind: 'session', percent: 42, resets_at: resets },
    { kind: 'weekly_all', percent: 0, resets_at: 'not a time' },
    { kind: 'weekly_scoped', percent: 7, scope: { model: { display_name: 'Opus' } } },
    { kind: 'weekly_scoped', percent: 0, scope: { model: { display_name: 'Haiku' } } },
    { kind: 'weekly_scoped', percent: 3 },
    { kind: 'session', percent: null },
  ];
  assert.deepEqual(claudeWindows({ limits }), [
    { key: '5 hours', label: '5 hours', used: 42, resetsAt: Date.parse(resets) },
    { key: 'week', label: 'week', used: 0, resetsAt: null },
    { key: 'week, Opus', label: 'week, Opus', used: 7, resetsAt: null },
    { key: 'week, other', label: 'week, other', used: 3, resetsAt: null },
  ]);
  // The answer of before, with no list.
  assert.deepEqual(claudeWindows({ five_hour: { utilization: 12.5, resets_at: resets }, seven_day: { utilization: 80 } }), [
    { key: '5 hours', label: '5 hours', used: 12.5, resetsAt: Date.parse(resets) },
    { key: 'week', label: 'week', used: 80, resetsAt: null },
  ]);
  assert.deepEqual(claudeWindows({ limits: [], five_hour: { utilization: Number.NaN } }), []);
});

test('the windows of a Codex plan are named by their length, and those of a model by its name', () => {
  const window = (hours, used = 10) => ({ used_percent: used, limit_window_seconds: hours * 3600, reset_at: 1_800_000_000 });
  const main = (primary, secondary) => codexWindows({ rate_limit: { primary_window: primary, secondary_window: secondary } }).map(({ label }) => label);
  assert.deepEqual(main(window(5), window(24 * 7)), ['5 hours', 'week']);
  assert.deepEqual(main(window(24 * 3), window(24 * 30)), ['3 days', 'month']);
  assert.deepEqual(main({ used_percent: 1 }, null), ['plan'], 'a length it does not say');
  const extras = [{ limit_name: 'Fast', rate_limit: { primary_window: window(5, 20), secondary_window: window(168, 0) } }, { limit_name: '', metered_feature: 'review', rate_limit: { primary_window: window(168, 1) } }, { rate_limit: { primary_window: window(168, 2) } }];
  assert.deepEqual(codexWindows({ additional_rate_limits: extras }), [
    { key: '5 hours, Fast', label: '5 hours, Fast', used: 20, resetsAt: 1_800_000_000_000 },
    { key: 'week, review', label: 'week, review', used: 1, resetsAt: 1_800_000_000_000 },
    { key: 'week, other', label: 'week, other', used: 2, resetsAt: 1_800_000_000_000 },
  ]);
});

test('an answer that says nothing of the plan is a failure, and one for too many questions says when to ask again', () => {
  assert.throws(() => planAnswer('Codex', null, NOW), /Codex did not say how much of the plan is used/);
  assert.throws(() => planAnswer('Codex', 'busy', NOW), /did not say/);
  assert.throws(() => planAnswer('Codex', { _rateLimited: true, retryAfterSeconds: 61 }, NOW), { message: 'Codex was asked too often. It answers again in 2 min.', resetAt: NOW + 120_000 });
  assert.throws(() => planAnswer('Codex', { _rateLimited: true, retryAfterSeconds: 0 }, NOW), /in 1 min/);
  const good = { rate_limit: {} };
  assert.equal(planAnswer('Codex', good, NOW), good);
});

function quota({ billings = { claude: 'plan', codex: 'plan' }, enabled = ['claude', 'codex'], ids = ['default', '/h/.claude-work'], claudeUsage, codexUsage } = {}) {
  const asked = [];
  const reader = quotaReader({
    isEnabled: (cli) => enabled.includes(cli),
    billingOf: async (cli) => billings[cli],
    accountOf: () => ids.at(-1),
    accounts: { ids: () => ids, label: (account) => `~${account}`, configDir: (account) => (account === 'default' ? null : account) },
    claudeUsage: async (dir) => {
      asked.push(dir);
      return claudeUsage ? claudeUsage() : { five_hour: { utilization: 50 } };
    },
    codexUsage: async () => {
      asked.push('codex');
      return codexUsage ? codexUsage() : { rate_limit: { primary_window: { used_percent: 5, limit_window_seconds: 18_000 } } };
    },
  });
  return { asked, read: () => reader.read(project, tools) };
}

test('the quota is that of the plans that pay for the project, with the account when there are more than one', async () => {
  const both = quota();
  assert.deepEqual(await both.read(), {
    value: {
      account: '~/h/.claude-work',
      parts: [
        { cli: 'claude', windows: [{ key: '5 hours', label: '5 hours', used: 50, resetsAt: null }] },
        { cli: 'codex', windows: [{ key: '5 hours', label: '5 hours', used: 5, resetsAt: null }] },
      ],
    },
  });
  assert.deepEqual(both.asked, ['/h/.claude-work', 'codex']);
  const one = quota({ ids: ['default'], billings: { claude: 'plan', codex: 'api' } });
  assert.deepEqual([(await one.read()).value.account, one.asked], [null, [null]], 'with a key there is nothing that runs out');
  const codexOnly = quota({ enabled: ['codex'] });
  assert.deepEqual([(await codexOnly.read()).value.account, codexOnly.asked], [null, ['codex']], 'the account is of Claude Code');
  const none = quota({ billings: { claude: 'api', codex: 'unknown' } });
  assert.deepEqual([await none.read(), none.asked], [{ value: { account: null, parts: [] } }, []]);
});

test('a plan that does not answer leaves the other in sight; when none does the source could not be read', async () => {
  const silent = async () => {
    throw new Error('getaddrinfo ENOTFOUND');
  };
  const { value, failures } = await quota({ claudeUsage: silent }).read();
  assert.deepEqual(value.parts[0], { cli: 'claude', windows: [], failed: 'Claude Code: getaddrinfo ENOTFOUND' });
  assert.equal(value.parts[1].windows.length, 1);
  assert.deepEqual(
    failures.map(({ message }) => message),
    ['Claude Code: getaddrinfo ENOTFOUND'],
  );
  await assert.rejects(quota({ claudeUsage: async () => ({ _rateLimited: true, retryAfterSeconds: 600 }), codexUsage: silent }).read(), { resetAt: NOW + 600_000 });
});
