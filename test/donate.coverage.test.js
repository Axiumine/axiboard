// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/donate.ts, loaded from its source: the donate box's amounts and
// its state of use.
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../shared/src/donate.ts');

const NOW = Date.UTC(2026, 11, 1);

test('the url is for the amount offered, and the default for anything else', () => {
  const offered = D.DONATE_AMOUNTS[0];
  assert.match(D.donateUrl(offered), /^https:\/\/www\.paypal\.com\/paypalme\/[^/]+\//);
  assert.ok(D.donateUrl(offered).endsWith(`/${offered}${D.DONATE_CURRENCY}`));
  assert.ok(D.donateUrl('0.01').endsWith(`/${D.DONATE_DEFAULT_AMOUNT}${D.DONATE_CURRENCY}`));
  assert.ok(D.DONATE_AMOUNTS.includes(D.DONATE_DEFAULT_AMOUNT));
});

test('the combo shows an amount with the euro sign', () => {
  assert.equal(D.donateLabel('1.49'), '€1.49');
});

test('a saved state is made whole, and anything that is not a state is a new one', () => {
  const fresh = { usageMs: 0, showAtMs: D.DONATE_EVERY_MS, hiddenUntil: 0, donated: false };
  assert.deepEqual(D.donateState(undefined), fresh);
  assert.deepEqual(D.donateState('x'), fresh);
  assert.deepEqual(D.donateState({ usageMs: -5, showAtMs: NaN, hiddenUntil: 'soon', donated: 'yes' }), fresh);
  assert.deepEqual(D.donateState({ usageMs: 10, showAtMs: 20, hiddenUntil: 30, donated: true }), { usageMs: 10, showAtMs: 20, hiddenUntil: 30, donated: true });
});

test('the box is due after the time of use, unless donated or held away for a month', () => {
  const used = { usageMs: D.DONATE_EVERY_MS };
  assert.equal(D.donateBoxDue({ usageMs: D.DONATE_EVERY_MS - 1 }, NOW), false);
  assert.equal(D.donateBoxDue(used, NOW), true);
  assert.equal(D.donateBoxDue({ ...used, donated: true }, NOW), false);
  assert.equal(D.donateBoxDue({ ...used, hiddenUntil: NOW + 1000 }, NOW), false);
  assert.equal(D.donateBoxDue({ ...used, hiddenUntil: NOW - 1 }, NOW), true);
  // A month that ends more than a month ahead is from a clock set back: it holds nothing.
  assert.equal(D.donateBoxDue({ ...used, hiddenUntil: NOW + D.DONATE_REAPPEAR_MS + 1 }, NOW), true);
  assert.equal(typeof D.donateBoxDue(used), 'boolean');
});

test('a step of use adds at most one step, and the X and Donate mark the state', () => {
  assert.equal(D.addDonateUsage({}, 60_000).usageMs, 60_000);
  assert.equal(D.addDonateUsage({ usageMs: 5 }, 10 * 60_000).usageMs, 5 + D.DONATE_MAX_STEP_MS);
  assert.equal(D.addDonateUsage({ usageMs: 5 }, -1).usageMs, 5);
  assert.equal(D.closeDonateBox({}, NOW).hiddenUntil, NOW + D.DONATE_REAPPEAR_MS);
  assert.ok(D.closeDonateBox({}).hiddenUntil > Date.now());
  assert.equal(D.markDonated({ usageMs: 7 }).donated, true);
  assert.equal(D.markDonated({ usageMs: 7 }).usageMs, 7);
});
