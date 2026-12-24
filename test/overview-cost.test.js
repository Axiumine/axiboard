// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Overview says of a cost (shared/src/overview/cost.ts): an estimate is in brackets and called so, what is
// paid by use is not, the two are never summed, and what is not known is never written as a number.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const Cost = require('../shared/src/overview/cost');

const part = (cli, usd, billing, unpriced = []) => ({ cli, usd, billing, unpriced });
const WEEK = { when: 'week', isPartial: false };
const figures = (parts, period = WEEK) => Cost.costFigures(parts, period).map(({ key, value, label }) => `${key}: ${value} ${label}`);

test('with a plan the cost is in brackets and called estimated, without one it is the cost', () => {
  assert.deepEqual(figures([part('claude', 39.3, 'plan')]), ['estimated: ($39.30) estimated · week']);
  assert.deepEqual(figures([part('claude', 39.3, 'api')]), ['cost: $39.30 cost · week']);
  assert.deepEqual(figures([part('opencode', 2, 'own')]), ['cost: $2.00 cost · week']);
});

test('when nobody knows how it is paid it is as with a plan', () => {
  assert.deepEqual(figures([part('claude', 39.3, 'unknown')]), ['estimated: ($39.30) estimated · week']);
});

test('a plan and a key in one week are two figures, never one sum', () => {
  assert.deepEqual(figures([part('claude', 27.2, 'plan'), part('codex', 10, 'api'), part('opencode', 2.1, 'own')]), [
    'cost: $12.10 cost · week', 'estimated: ($27.20) estimated · week',
  ]);
});

test('with nothing spent the cost is zero, and with the sessions still being read it is not known', () => {
  assert.deepEqual(figures([]), ['cost: $0.00 cost · week']);
  assert.deepEqual(figures([part('claude', 0, 'plan')]), ['cost: $0.00 cost · week']);
  assert.deepEqual(figures([], { when: 'week', isPartial: true }), ['cost: – cost · week']);
});

test('what leaves something out is a minimum, and with nothing priced it is not known', () => {
  assert.deepEqual(figures([part('claude', 5, 'plan', ['new-model'])]), ['estimated: ($5.00+) estimated · week']);
  assert.deepEqual(figures([part('codex', 5, 'api')], { when: 'today', isPartial: true }), ['cost: $5.00+ cost · today']);
  assert.deepEqual(figures([part('codex', 0, 'api', ['new-model'])]), ['cost: – cost · week']);
});

test('the hint says what the number is, what it leaves out and what it cannot know', () => {
  const hint = (parts, period = WEEK) => Cost.costFigures(parts, period).map((figure) => figure.hint);
  const NOW_PAID = 'All of it counts as paid the way it is now, and a key that is only in a file the shell reads is not seen.';
  assert.deepEqual(hint([part('claude', 5, 'plan', ['new-model', 'other-model']), part('claude', 1, 'plan', ['new-model'])]), [
    `Claude Code: what the tokens would cost at the prices of the API, not what the plan costs. + 2 models without a price: new-model, other-model. ${NOW_PAID}`,
  ]);
  assert.deepEqual(hint([part('codex', 5, 'api', ['new-model']), part('opencode', 1, 'own')]), [
    `Codex: counted from the tokens at the prices of the API, not from the bill. OpenCode: the cost it declares. + 1 model without a price: new-model. ${NOW_PAID}`,
  ]);
  assert.match(hint([part('claude', 5, 'unknown')])[0], /How Claude Code is paid is not known\./);
  assert.deepEqual(hint([part('opencode', 1, 'own')], { when: 'week', isPartial: true }), ['OpenCode: the cost it declares. The sessions of before are still being read: there may be more.']);
  assert.deepEqual(hint([], { when: 'week', isPartial: true }), ['The sessions are still being read.']);
  assert.deepEqual(hint([]), ['No session of this project used a model yet.']);
});

test('one hint for costs of both kinds leaves out what cost nothing', () => {
  const hint = Cost.costHint([part('claude', 5, 'plan'), part('codex', 2, 'api'), part('opencode', 0, 'own')]);
  assert.match(hint, /^Codex: counted .* Claude Code: what the tokens would cost .* All of it counts as paid/);
  assert.doesNotMatch(hint, /OpenCode/);
  assert.equal(Cost.costHint([]), '');
});

test('on one line a cost says what it is, and at least when a model of it has no price', () => {
  const cases = [
    [part('claude', 3.5, 'plan'), '($3.50) estimated', '($3.50) estimated'],
    [part('claude', 3.5, 'plan', ['m']), '($3.50+) estimated', '($3.50+) estimated, at least'],
    [part('codex', 3.5, 'api'), '$3.50', '$3.50'],
    [part('codex', 3.5, 'api', ['m']), '$3.50+', '$3.50+, at least'],
    [part('codex', 0.004, 'api'), '< $0.01', '< $0.01'],
    [part('claude', 0, 'plan'), '$0.00', '$0.00'],
    [part('claude', 0, 'plan', ['m']), '–', '– · no price'],
  ];
  for (const [one, text, line] of cases) assert.deepEqual([Cost.costText(one), Cost.costLine(one)], [text, line]);
});

test('the detail of a cost is its CLI, how it is paid and what has no price', () => {
  assert.equal(Cost.costDetail(part('claude', 3, 'plan')), 'Claude Code: an estimate, as a plan pays for it now');
  assert.equal(Cost.costDetail(part('codex', 3, 'api', ['m'])), 'Codex: paid by use, as it is now · 1 model without a price: m');
  assert.equal(Cost.costDetail(part('opencode', 3, 'own')), 'OpenCode: the cost it declares');
  assert.equal(Cost.costDetail(part('claude', 3, 'unknown')), 'Claude Code: an estimate, as how it is paid is not known');
});

test('over a column a cost is short, and in full in its tooltip', () => {
  assert.deepEqual(Cost.kindTotal([part('claude', 1200.5, 'plan'), part('claude', 34.25, 'plan')], true), { usd: 1234.75, text: '($1,235)', all: '($1,234.75) estimated' });
  assert.deepEqual(Cost.kindTotal([part('codex', 9.994, 'api', ['m'])], false), { usd: 9.994, text: '$9.99+', all: '$9.99+ paid' });
  assert.deepEqual(Cost.kindTotal([part('codex', 0, 'api', ['m'])], false), { usd: 0, text: '–', all: '– paid' });
});
