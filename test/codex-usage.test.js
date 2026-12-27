// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { transformUsageResponse, windowLabel, getOAuthToken } = require(srcPaths.file('codex-auth'));

// Shape captured from a live GET /backend-api/wham/usage.
function response(over = {}) {
  return {
    plan_type: 'pro',
    rate_limit: {
      allowed: true,
      limit_reached: false,
      primary_window: { used_percent: 8, limit_window_seconds: 604800, reset_at: 1788275401 },
      secondary_window: null,
    },
    additional_rate_limits: [],
    credits: { has_credits: false, unlimited: false, balance: '0' },
    rate_limit_reset_credits: { available_count: 1 },
    ...over,
  };
}

test('the account window becomes a gauge row', () => {
  const u = transformUsageResponse(response());
  assert.equal(u.runtime, 'codex');
  assert.equal(u.limits.length, 1);
  assert.equal(u.limits[0].percent, 8);
  assert.equal(u.limits[0].short, '1wk');
  assert.equal(u.limits[0].runtime, 'codex');
  assert.ok(u.limits[0].reset, 'a reset time is rendered');
});

test('window names are derived from their length, not a fixed list', () => {
  // codex reports a duration in seconds rather than naming the bucket, so an
  // unfamiliar window still gets a label instead of being dropped.
  assert.equal(windowLabel(18000), '5h');
  assert.equal(windowLabel(604800), '1wk');
  assert.equal(windowLabel(86400), '1d');
  assert.equal(windowLabel(3600), '1h');
  assert.equal(windowLabel(0), null);
  assert.equal(windowLabel(undefined), null);
});

test('per-model limits are included only once they have been used', () => {
  // A Pro account lists a window for every model it has; rendering the unused
  // ones would fill the status bar with empty bars.
  const u = transformUsageResponse(
    response({
      additional_rate_limits: [
        {
          limit_name: 'GPT-5.3-Codex-Spark',
          rate_limit: {
            primary_window: { used_percent: 0, limit_window_seconds: 18000, reset_at: 1787825156 },
            secondary_window: { used_percent: 12, limit_window_seconds: 604800, reset_at: 1788222410 },
          },
        },
        {
          limit_name: 'gpt-reserve',
          rate_limit: {
            primary_window: { used_percent: 0, limit_window_seconds: 604800, reset_at: 1788411956 },
            secondary_window: null,
          },
        },
      ],
    }),
  );
  const labels = u.limits.map((l) => l.label);
  assert.equal(u.limits.length, 2, labels.join(', '));
  assert.ok(labels.some((l) => l.includes('GPT-5.3-Codex-Spark')));
  assert.ok(!labels.some((l) => l.includes('gpt-reserve')), 'unused model window dropped');
});

test('a percentage is floored, never rounded up past the real figure', () => {
  const u = transformUsageResponse(
    response({
      rate_limit: { primary_window: { used_percent: 8.9, limit_window_seconds: 604800, reset_at: 1788275401 } },
    }),
  );
  assert.equal(u.limits[0].percent, 8);
});

test('plan, credits and reset credits are carried through', () => {
  const u = transformUsageResponse(
    response({
      credits: { has_credits: true, unlimited: false, balance: '12.50' },
      rate_limit_reset_credits: { available_count: 2 },
    }),
  );
  assert.equal(u.planType, 'pro');
  assert.equal(u.credits.balance, '12.50');
  assert.equal(u.resetCredits, 2);
});

test('a window with no percentage is skipped rather than shown as zero', () => {
  const u = transformUsageResponse(
    response({
      rate_limit: { primary_window: { used_percent: null, limit_window_seconds: 604800 } },
    }),
  );
  assert.equal(u.limits, undefined);
});

test('an empty or missing response yields nothing to render', () => {
  assert.deepEqual(transformUsageResponse(null), {});
  const u = transformUsageResponse({});
  assert.equal(u.limits, undefined);
});

test('a limit that has been hit is flagged', () => {
  const u = transformUsageResponse(
    response({
      rate_limit: { limit_reached: true, primary_window: { used_percent: 100, limit_window_seconds: 604800, reset_at: 1788275401 } },
    }),
  );
  assert.equal(u.limitReached, true);
  assert.equal(u.limits[0].severity, 'high');
});

test('a missing auth.json reads as signed out, not an error', () => {
  const prev = process.env.CODEX_HOME;
  try {
    process.env.CODEX_HOME = '/definitely/not/a/codex/home';
    assert.equal(getOAuthToken(), null);
  } finally {
    if (prev === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = prev;
  }
});

// Characterization of the fetch path and codexHome (written before the
// TypeScript port; the assertions are the JS version's outputs).
const codexAuth = require(srcPaths.file('codex-auth'));
const fsForCodex = require('fs');
const osForCodex = require('os');
const pathForCodex = require('path');

async function withCodexHome(auth, reply, fn) {
  const prev = process.env.CODEX_HOME;
  const prevFetch = global.fetch;
  const prevError = console.error;
  const dir = fsForCodex.mkdtempSync(pathForCodex.join(osForCodex.tmpdir(), 'codex-home-'));
  const calls = [];
  try {
    if (auth) fsForCodex.writeFileSync(pathForCodex.join(dir, 'auth.json'), JSON.stringify(auth));
    process.env.CODEX_HOME = dir;
    console.error = () => {};
    global.fetch = async (url, opts) => {
      calls.push({ url, opts });
      return reply();
    };
    await fn(calls, dir);
  } finally {
    if (prev === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = prev;
    global.fetch = prevFetch;
    console.error = prevError;
    fsForCodex.rmSync(dir, { recursive: true, force: true });
  }
}

function codexReply(status, body, headers = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    statusText: `status ${status}`,
    headers: { get: (k) => headers[k.toLowerCase()] ?? null },
    json: async () => body,
  };
}

test('codexHome is CODEX_HOME resolved, or ~/.codex', () => {
  const prev = process.env.CODEX_HOME;
  try {
    process.env.CODEX_HOME = 'relative/codex';
    assert.equal(codexAuth.codexHome(), pathForCodex.resolve('relative/codex'));
    delete process.env.CODEX_HOME;
    assert.equal(codexAuth.codexHome(), pathForCodex.join(osForCodex.homedir(), '.codex'));
  } finally {
    if (prev === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = prev;
  }
});

test('the token and account id are read from auth.json', async () => {
  await withCodexHome(
    { tokens: { access_token: 'a', account_id: 'acc' } },
    () => codexReply(200, {}),
    async () => {
      assert.deepEqual(getOAuthToken(), { accessToken: 'a', accountId: 'acc' });
    },
  );
  await withCodexHome(
    { tokens: { access_token: 'a' } },
    () => codexReply(200, {}),
    async () => {
      assert.deepEqual(getOAuthToken(), { accessToken: 'a', accountId: null });
    },
  );
  await withCodexHome(
    { tokens: {} },
    () => codexReply(200, {}),
    async () => {
      assert.equal(getOAuthToken(), null);
    },
  );
});

test('fetchUsage sends the token, the originator and the account id', async () => {
  await withCodexHome(
    { tokens: { access_token: 'tok', account_id: 'acc' } },
    () => codexReply(200, { plan_type: 'plus' }),
    async (calls) => {
      assert.deepEqual(await codexAuth.fetchUsage(), { plan_type: 'plus' });
      assert.equal(calls[0].url, codexAuth.USAGE_URL);
      assert.equal(codexAuth.USAGE_URL, 'https://chatgpt.com/backend-api/wham/usage');
      assert.deepEqual(calls[0].opts.headers, {
        Authorization: 'Bearer tok',
        'Content-Type': 'application/json',
        originator: 'codex_cli_rs',
        'chatgpt-account-id': 'acc',
      });
      assert.ok(calls[0].opts.signal instanceof AbortSignal);
    },
  );
  await withCodexHome(
    { tokens: { access_token: 'tok' } },
    () => codexReply(200, {}),
    async (calls) => {
      await codexAuth.fetchUsage();
      assert.equal('chatgpt-account-id' in calls[0].opts.headers, false);
    },
  );
});

test('fetchAndTransformUsage: signed out, rate limited, API error, thrown error, success', async () => {
  await withCodexHome(
    null,
    () => codexReply(200, {}),
    async (calls) => {
      assert.deepEqual(await codexAuth.fetchAndTransformUsage(), { _error: true, message: 'Could not fetch Codex usage (not signed in, or API error)' });
      assert.equal(calls.length, 0);
    },
  );
  const auth = { tokens: { access_token: 'tok' } };
  await withCodexHome(
    auth,
    () => codexReply(429, null, { 'retry-after': '7' }),
    async () => {
      assert.deepEqual(await codexAuth.fetchAndTransformUsage(), { _rateLimited: true, retryAfterSeconds: 7 });
    },
  );
  await withCodexHome(
    auth,
    () => codexReply(429, null),
    async () => {
      assert.deepEqual(await codexAuth.fetchUsage(), { _rateLimited: true, retryAfterSeconds: 0 });
    },
  );
  await withCodexHome(
    auth,
    () => codexReply(503, null),
    async () => {
      assert.equal(await codexAuth.fetchUsage(), null);
      assert.deepEqual(await codexAuth.fetchAndTransformUsage(), { _error: true, message: 'Could not fetch Codex usage (not signed in, or API error)' });
    },
  );
  await withCodexHome(
    auth,
    () => {
      throw new Error('offline');
    },
    async () => {
      assert.deepEqual(await codexAuth.fetchAndTransformUsage(), { _error: true, message: 'offline' });
    },
  );
  await withCodexHome(
    auth,
    () => codexReply(200, { plan_type: 'pro', rate_limit: { limit_reached: true } }),
    async () => {
      assert.deepEqual(await codexAuth.fetchAndTransformUsage(), { runtime: 'codex', planType: 'pro', limitReached: true });
    },
  );
});

test('formatResetTime: empty or invalid is null; seconds, ms and ISO land on the same time', () => {
  assert.equal(codexAuth.formatResetTime(null), null);
  assert.equal(codexAuth.formatResetTime(0), null);
  assert.equal(codexAuth.formatResetTime('nope'), null);
  const far = new Date(2031, 5, 3, 9, 0, 0);
  const s = codexAuth.formatResetTime(Math.floor(far.getTime() / 1000));
  assert.match(s, /^Jun 3 at 9am \(.*\)$/);
  assert.equal(codexAuth.formatResetTime(far.getTime()), s);
  assert.equal(codexAuth.formatResetTime(far.toISOString()), s);
  const soon = new Date();
  soon.setHours(23, 5, 0, 0);
  assert.match(codexAuth.formatResetTime(soon.getTime()), /^11:05pm \(.*\)$/);
});

test('a window of four weeks or more is named in months', () => {
  assert.equal(windowLabel(30 * 86400), '1mo');
  assert.equal(windowLabel(60 * 86400), '2mo');
  assert.equal(windowLabel(28 * 86400), '1mo');
  assert.equal(windowLabel(27 * 86400), '4wk');
});

test("a window with no length gets a plain name, and a model window one with the model's", () => {
  const noLength = { used_percent: 5, reset_at: 1788275401 };
  const u = transformUsageResponse(
    response({
      rate_limit: { primary_window: noLength, secondary_window: { used_percent: 6, limit_window_seconds: 18000, reset_at: 1788275401 } },
      additional_rate_limits: [{ limit_name: 'gpt-x', rate_limit: { primary_window: { used_percent: 3, reset_at: 1788275401 } } }],
    }),
  );
  assert.deepEqual(
    u.limits.map((l) => [l.short, l.label, l.model]),
    [
      ['Codex', 'Codex usage', null],
      ['5h', 'Codex 5h', null],
      ['Codex', 'gpt-x (window)', 'gpt-x'],
    ],
  );
});

test('the second account window is a row of its own, and a model is named by its feature when it has no name', () => {
  const u = transformUsageResponse(
    response({
      rate_limit: {
        primary_window: { used_percent: 8, limit_window_seconds: 18000, reset_at: 1788275401 },
        secondary_window: { used_percent: 30, limit_window_seconds: 604800, reset_at: 1788275401 },
      },
      additional_rate_limits: [{ metered_feature: 'codex_other', rate_limit: { primary_window: { used_percent: 4, limit_window_seconds: 18000, reset_at: 1788275401 } } }, { rate_limit: { primary_window: { used_percent: 5, limit_window_seconds: 18000, reset_at: 1788275401 } } }],
    }),
  );
  assert.deepEqual(
    u.limits.map((l) => [l.short, l.label, l.model]),
    [
      ['5h', 'Codex 5h', null],
      ['1wk', 'Codex 1wk', null],
      ['5h', 'codex_other (5h)', 'codex_other'],
      ['5h', 'Codex 5h', null],
    ],
  );
});

test('a reset is shown only when the window gives a reset time, and credits and reset credits without a figure read as none', () => {
  const u = transformUsageResponse(
    response({
      rate_limit: { primary_window: { used_percent: 8, limit_window_seconds: 18000, reset_after_seconds: 600 }, secondary_window: { used_percent: 9, limit_window_seconds: 18000 } },
      credits: { has_credits: true },
      rate_limit_reset_credits: {},
    }),
  );
  assert.deepEqual(
    u.limits.map((l) => l.reset),
    [null, null],
  );
  assert.deepEqual(u.credits, { balance: null, unlimited: false, hasCredits: true });
  assert.equal(u.resetCredits, 0);
});

test('how Codex is logged in: a ChatGPT plan, an API key, or not at all (and never the key itself)', async () => {
  const mode = async (auth) => {
    let found;
    await withCodexHome(
      auth,
      () => codexReply(200, {}),
      async () => {
        found = codexAuth.getAuthMode();
      },
    );
    return found;
  };
  assert.equal(await mode({ auth_mode: 'chatgpt', tokens: { access_token: 'a' } }), 'chatgpt');
  assert.equal(await mode({ tokens: { access_token: 'a' } }), 'chatgpt');
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_api_key -- a made-up value of a test
  assert.equal(await mode({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-x' }), 'apikey');
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_api_key -- a made-up value of a test
  assert.equal(await mode({ auth_mode: 'apikey' }), 'apikey');
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_api_key -- a made-up value of a test
  assert.equal(await mode({ OPENAI_API_KEY: 'sk-x' }), 'apikey');
  assert.equal(await mode({ OPENAI_API_KEY: '' }), null);
  assert.equal(await mode({ tokens: {} }), null);
  assert.equal(await mode({}), null);
  assert.equal(await mode(null), null);
  const prev = process.env.CODEX_HOME;
  try {
    process.env.CODEX_HOME = '/definitely/not/a/codex/home';
    assert.equal(codexAuth.getAuthMode(), null);
  } finally {
    if (prev === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = prev;
  }
});

test('fetchUsage: a body that is JSON null is no usage', async () => {
  await withCodexHome(
    { tokens: { access_token: 'tok' } },
    () => codexReply(200, null),
    async () => {
      assert.equal(await codexAuth.fetchUsage(), null);
    },
  );
});
