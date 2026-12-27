// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-errors.ts: why a headless Claude Code run failed (a used-up limit, a missing login, a busy service, a rate limit), read from
// the CLI's own result line, its stream and its stderr, and when the limit ends if the text says.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { claudeFailure, clockReset } = require(srcPaths.file('factory/claude-errors'));

const NOW = Date.parse('2026-12-18T10:00:00.000Z');
const line = (object) => `${JSON.stringify(object)}\n`;
const failed = (text, extra = {}) => ({ type: 'result', subtype: 'success', is_error: true, result: text, ...extra });
const read = (input) => claudeFailure({ result: null, stdout: '', stderr: '', now: NOW, ...input });
const kindOf = (text, extra) => read({ result: failed(text, extra) })?.errorKind;

test('the texts of a used-up limit are quota, whichever way the CLI words it', () => {
  for (const text of [
    "You've hit your limit \u00b7 resets 3pm (Europe/Rome)",
    'Claude AI usage limit reached|1797595200',
    '5-hour limit reached \u2219 resets 3pm',
    'Weekly limit reached \u2219 resets Dec 20, 10am',
    'Your credit balance is too low to access the Anthropic API',
    'You are out of extra usage',
    'API Error: 400 billing_error: insufficient_funds',
    'Claude usage limit reached. Your limit will reset at 3pm.',
  ])
    assert.equal(kindOf(text), 'quota', text);
});

test('a missing or expired login is auth', () => {
  for (const text of ['Invalid API key \u00b7 Please run /login', 'Not logged in \u00b7 Please run /login', 'OAuth token has expired. Please run /login', 'API Error: 401 {"type":"error","error":{"type":"authentication_error","message":"x"}}', 'Could not resolve authentication method'])
    assert.equal(kindOf(text), 'auth', text);
});

test('a rate limit of the API is rate, and an overloaded or failing service is transient', () => {
  for (const text of ['API Error: 429 {"error":{"type":"rate_limit_error"}}', 'Too many requests']) assert.equal(kindOf(text), 'rate', text);
  for (const text of ['API Error: 529 {"error":{"type":"overloaded_error","message":"Overloaded"}}', 'API Error: 500 Internal server error', 'API Error: 503 Service Unavailable', 'API Error: 502 Bad Gateway', 'API Error: 504', 'Unable to connect to the API: ECONNRESET', 'fetch failed', 'Request timed out: ETIMEDOUT'])
    assert.equal(kindOf(text), 'transient', text);
});

test('a model that could not give its answer in the required shape is transient: the stage is tried once more', () => {
  const result = { type: 'result', subtype: 'error_max_structured_output_retries', is_error: true };
  assert.equal(read({ result })?.errorKind, 'transient');
  assert.equal(read({ result: { ...result, is_error: false } }), null);
});

test('the status the CLI reports counts as text, and a usage limit wins over the 429 it comes with', () => {
  assert.equal(kindOf('The request failed', { api_error_status: 529 }), 'transient');
  assert.equal(kindOf('The request failed', { api_error_status: 401 }), 'auth');
  assert.equal(kindOf('The request failed', { api_error_status: 'x' }), undefined);
  assert.equal(kindOf("API Error: 429 You've hit your limit", { api_error_status: 429 }), 'quota');
});

test("what is not an error of the provider is not classified: the model's own words, a budget, a turn limit, a timeout, a cancel", () => {
  assert.equal(read({ result: { type: 'result', is_error: false, result: 'The rate limit of the API is 5 per minute', structured_output: null } }), null);
  assert.equal(kindOf('error_max_budget_usd'), undefined);
  assert.equal(read({ result: failed('Reached the maximum number of turns', { subtype: 'error_max_turns' }) }), null);
  assert.equal(read({ result: failed('') }), null);
  assert.equal(read({ result: failed(undefined) }), null);
  assert.equal(read({}), null, 'no result and nothing on stderr');
});

test('a run with no result line is read from its stderr', () => {
  assert.equal(read({ stderr: 'Error: Invalid API key \u00b7 Please run /login' })?.errorKind, 'auth');
  assert.equal(read({ stderr: 'Claude AI usage limit reached|1797595200' })?.errorKind, 'quota');
  assert.equal(read({ stderr: 'something else entirely' }), null);
});

test('a path, a line number or a project name on stderr is not a limit, a login or a failing service', () => {
  for (const stderr of [
    "Error: ENOENT: no such file or directory, open '/work/billing-service/spec.md'",
    'Error: boom\n    at run (/app/cli.js:401:15)\n    at main (/app/cli.js:529:3)\n    at x (/app/cli.js:429:9)',
    "Error: cannot read '/srv/app/login/index.ts' and '/srv/app/login.ts'",
    'Context limit reached',
    'listening on localhost:500',
  ])
    assert.equal(read({ stderr }), null, stderr);
  assert.equal(read({ stderr: 'Please run /login.' })?.errorKind, 'auth');
  assert.equal(read({ stderr: 'API Error: 401.' })?.errorKind, 'auth');
  assert.equal(read({ stderr: 'Error: billing error on this account' })?.errorKind, 'quota');
});

test('the subtype of an error result is read with its text', () => {
  assert.equal(read({ result: { type: 'result', is_error: true, subtype: 'error_during_execution', result: 'API Error: 529 overloaded' } })?.errorKind, 'transient');
  assert.equal(read({ result: { type: 'result', is_error: true, subtype: 7 } }), null);
});

test('the end of a limit: the epoch the text carries, or the one a rejected limit event of the stream says', () => {
  const at = new Date(1_797_595_200 * 1000).toISOString();
  assert.equal(read({ result: failed('Claude AI usage limit reached|1797595200') })?.resetsAt, at);
  const event = { type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1_797_595_200, rateLimitType: 'five_hour' } };
  const stdout = `not json\n${line({ type: 'system' })}${line({ ...event, rate_limit_info: { status: 'allowed', resetsAt: 1 } })}${line(event)}`;
  assert.equal(read({ result: failed("You've hit your limit"), stdout })?.resetsAt, at);
  assert.equal(read({ result: failed("You've hit your limit"), stdout: line({ ...event, rate_limit_info: { ...event.rate_limit_info, resetsAt: 1_797_595_200_000 } }) })?.resetsAt, at, 'milliseconds too');
});

test('an event that is not a rejection, has no time or an old one gives none; the text is tried then', () => {
  const none = (info) => read({ result: failed("You've hit your limit"), stdout: line({ type: 'rate_limit_event', rate_limit_info: info }) });
  for (const info of [{ status: 'allowed_warning', resetsAt: 1_797_595_200 }, { status: 'rejected' }, { status: 'rejected', resetsAt: 'x' }, { status: 'rejected', resetsAt: 5 }, null, 4]) {
    assert.equal(none(info)?.resetsAt, undefined, JSON.stringify(info));
  }
  const past = read({ result: failed('usage limit reached|1700000000') });
  assert.deepEqual(past, { errorKind: 'quota' });
  assert.equal(none({ status: 'rejected', resetsAt: 'x' }).errorKind, 'quota');
  const fromText = read({ result: failed("You've hit your limit \u00b7 resets 3pm"), stdout: line({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed' } }) });
  assert.equal(fromText.resetsAt, '2026-12-18T15:00:00.000Z');
});

test('the clock time of a text: the next time it is that hour, in the zone it names or on this computer', () => {
  assert.equal(clockReset('resets 3pm', NOW), Date.parse('2026-12-18T15:00:00.000Z'));
  assert.equal(clockReset('resets 9am', NOW), Date.parse('2026-12-19T09:00:00.000Z'), 'already past today: tomorrow');
  assert.equal(clockReset('Resets at 12:30 AM.', NOW), Date.parse('2026-12-19T00:30:00.000Z'));
  assert.equal(clockReset('reset 12pm', NOW), Date.parse('2026-12-18T12:00:00.000Z'));
  assert.equal(clockReset('resets 3pm (Europe/Rome)', NOW), Date.parse('2026-12-18T14:00:00.000Z'));
  assert.equal(clockReset('resets 11:15pm (America/New_York)', NOW), Date.parse('2026-12-19T04:15:00.000Z'));
});

test('a text that names the day is that day, of the next year when it is past; "try again at" is a time too', () => {
  assert.equal(clockReset('resets Dec 20, 10am', NOW), Date.parse('2026-12-20T10:00:00.000Z'));
  assert.equal(clockReset('Your limit resets Dec 24 at 6:30pm (Europe/Rome)', NOW), Date.parse('2026-12-24T17:30:00.000Z'));
  assert.equal(clockReset('resets Nov 12, 6pm (UTC)', NOW), Date.parse('2027-11-12T18:00:00.000Z'));
  assert.equal(clockReset('You have hit your usage limit. Try again at 4:30 PM (UTC).', NOW), Date.parse('2026-12-18T16:30:00.000Z'));
});

test('a clock time that cannot be read is no time', () => {
  for (const text of ['resets 13pm', 'resets 0am', 'resets 3:75pm', 'resets 3pm (Nowhere/Land)', 'resets foo 12, 6pm', 'resets Dec 20, soon', 'no time here', '']) assert.equal(clockReset(text, NOW), null, text);
});

test('a limit that ended already, or a time too far, is a reset the engine can clamp: the failure still says it', () => {
  const far = read({ result: failed('usage limit reached|1900000000') });
  assert.equal(far.resetsAt, new Date(1_900_000_000 * 1000).toISOString());
});

test('a line of the stream that names the event but is cut or is no object says nothing', () => {
  const stdout = `{"type":"rate_limit_event","rate_li\n${line([{ type: 'rate_limit_event' }])}`;
  assert.deepEqual(read({ result: failed("You've hit your limit"), stdout }), { errorKind: 'quota' });
});
