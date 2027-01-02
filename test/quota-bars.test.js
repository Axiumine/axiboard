// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/quota-bars.ts, which the phone and the terminal draw from.
const paths = require('../testing/paths');
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { limitReached, quotaGroup, quotaTitle, readTime } = require(paths.file('shared/src/quota-bars'));

describe('the quotas of the status bar', () => {
  it('has a bar for each limit, named as the desktop names it, with its level', () => {
    const group = quotaGroup('Claude', {
      limits: [
        { kind: 'session', label: 'Current session', percent: 12, reset: 'at 14:00' },
        { kind: 'weekly_all', label: 'Week (all models)', percent: 60 },
        { kind: 'weekly_model', label: 'Week (Opus)', model: 'Opus', percent: 80 },
        { kind: 'weekly_model', percent: 1 },
      ],
    });
    assert.deepStrictEqual(
      group?.rows.map(({ short, percent, level }) => [short, percent, level]),
      [
        ['5h', 12, 'low'],
        ['Week', 60, 'mid'],
        ['Opus', 80, 'high'],
        ['Week', 1, 'low'],
      ],
    );
    assert.strictEqual(group?.rows[0]?.line, 'Claude — Current session: 12% — resets at 14:00');
    assert.strictEqual(group?.rows[3]?.line, 'Claude — Week: 1%');
  });
  it('takes the names Codex gives its windows, and the session alone of an older answer', () => {
    assert.strictEqual(quotaGroup('Codex', { limits: [{ short: '5h', label: '5 hours', percent: 3 }] })?.rows[0]?.short, '5h');
    assert.deepStrictEqual(quotaGroup('Claude', { session: 7, sessionReset: 'soon' })?.rows, [{ short: '5h', percent: 7, level: 'low', line: 'Claude — Current session: 7% — resets soon' }]);
  });
  it('says when the figures were read, and is the same bars without', () => {
    const readAt = new Date(2027, 0, 2, 9, 5).getTime();
    const usage = { limits: [{ kind: 'session', label: 'Current session', percent: 12, reset: 'at 14:00' }], session: 12 };
    const group = quotaGroup('Claude', { ...usage, readAt });
    assert.strictEqual(group?.rows[0]?.line, 'Claude — Current session: 12% — resets at 14:00 — read at 09:05');
    const bars = (one) => one.rows.map(({ short, percent, level }) => [short, percent, level]);
    assert.deepStrictEqual(bars(group), bars(quotaGroup('Claude', usage)));
    assert.strictEqual(readTime({ readAt }), '09:05');
    for (const older of [usage, null, { readAt: 'now' }, { readAt: Number.NaN }]) assert.strictEqual(readTime(older), null);
  });
  it('is nothing when the computer has no figures', () => {
    for (const usage of [undefined, null, {}, 'no', { _error: true, message: 'signed out' }, { limits: [] }, { limits: [{ label: 'x' }] }]) assert.strictEqual(quotaGroup('Claude', usage), null);
  });
  it('says every limit in the tooltip, and whose Claude account it is', () => {
    const claude = quotaGroup('Claude', { session: 7 }, 'Work');
    const codex = quotaGroup('Codex', { limits: [{ short: 'Week', label: 'Week', percent: 3 }] });
    assert.strictEqual(quotaTitle([claude, codex]), 'Claude (Work) — Current session: 7%\nCodex — Week: 3%');
  });
});

describe('whether a CLI has no quota left', () => {
  const full = (limit) => ({ limits: [{ label: 'x', percent: 100, ...limit }] });

  it('is so for Claude at its 5-hour or weekly window, not at a model’s own', () => {
    assert.equal(limitReached('claude', full({ kind: 'session' })), true);
    assert.equal(limitReached('claude', full({ kind: 'weekly_all' })), true);
    assert.equal(limitReached('claude', full({ kind: 'weekly_model', model: 'Opus' })), false);
    assert.equal(limitReached('claude', { session: 99 }), false);
    assert.equal(limitReached('claude', { session: 100 }), true);
    assert.equal(limitReached('claude', null), false);
  });

  it('is so for Codex when it says so, or a window of the account is full', () => {
    assert.equal(limitReached('codex', { limitReached: true }), true);
    assert.equal(limitReached('codex', full({ kind: 'primary' })), true);
    assert.equal(limitReached('codex', full({ kind: 'primary', model: 'mini' })), false);
    assert.equal(limitReached('codex', { limits: [] }), false);
  });
});
