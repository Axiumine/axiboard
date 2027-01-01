// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { countText, deploymentState, errorTitle, githubUrl, LIST_POLL_MS, LOW_BUDGET, pollDelay, RUN_MENU_LABELS, RUN_POLL_MS, runMenu, stateOf, lowBudgetText, disabledWorkflowText } = require('../shared/src/actions-screen-model.ts');
const { dispatchFields, graphLayout, logLines, parseQuery, setQualifier, triggerText, validateDispatch } = require('../shared/src/actions-model.ts');

const { describe, it } = test;

const run = (extra = {}) => ({ status: 'completed', conclusion: 'success', ...extra });

describe('a run\'s "…" on the phone', () => {
  it('offers only what the account may do, as the desktop', () => {
    assert.deepEqual(runMenu(run(), false), ['view-file', 'web', 'browser']);
    assert.deepEqual(runMenu(run(), true), ['view-file', 'rerun', 'web', 'browser', 'delete']);
    assert.deepEqual(runMenu(run({ conclusion: 'failure' }), true), ['view-file', 'rerun', 'rerun-failed', 'web', 'browser', 'delete']);
    assert.deepEqual(runMenu(run({ status: 'in_progress', conclusion: null }), true), ['view-file', 'cancel', 'web', 'browser']);
    assert.ok(runMenu(run({ conclusion: 'action_required' }), true).includes('approve'));
    for (const key of runMenu(run({ conclusion: 'failure' }), true)) assert.ok(RUN_MENU_LABELS[key]);
  });
});

describe('the words and icons of the list', () => {
  it('counts runs as GitHub does', () => {
    assert.equal(countText(31000, false), '2,500+ workflow runs');
    assert.equal(countText(1, false), '1 workflow run');
    assert.equal(countText(4, true), '4 workflow run results');
  });

  it('says what started a run, from the shared model', () => {
    assert.equal(triggerText({ event: 'push', sha: 'abcdef1234', actor: 'dev-one' }), 'Commit abcdef1 pushed by dev-one');
    assert.equal(setQualifier(parseQuery('flaky').text, 'is', 'failure'), 'is:failure flaky');
  });

  it("reads a deployment's state", () => {
    assert.deepEqual(deploymentState({ state: 'active', status: 'success' }), { bucket: 'success', label: 'Active' });
    assert.deepEqual(deploymentState({ state: 'inactive', status: 'in_progress' }), { bucket: 'running', label: 'In progress' });
  });
});

describe('reading again by itself', () => {
  it("every 30 s for a list, every 5 s for a running run, never past GitHub's budget", () => {
    assert.equal(pollDelay(undefined, false, true), 30_000);
    assert.equal(pollDelay({ ok: true }, true), 5_000);
    assert.equal(pollDelay({ ok: true }, false), false);
    assert.equal(pollDelay({ ok: true, rate: { limit: 5000, remaining: 120, resetAt: null } }, true), false);
    assert.equal(pollDelay({ error: 'x' }, true), 5_000);
  });
});

describe('the shared model on the phone', () => {
  it('builds the graph and the "Run workflow" fields as the desktop', () => {
    const graph = graphLayout(
      [
        { key: 'build', matrix: true },
        { key: 'test', needs: ['build'] },
      ],
      [{ id: 1, name: 'build (a)', status: 'completed', conclusion: 'success' }],
    );
    assert.deepEqual(
      graph.columns.map((c) => c.map((n) => n.key)),
      [['build'], ['test']],
    );
    const fields = dispatchFields({ dry: { type: 'boolean', default: true } });
    assert.deepEqual(validateDispatch(fields, { dry: 'false' }), { inputs: { dry: 'false' } });
    assert.deepEqual(logLines('2026-01-01T10:00:00.000Z ##[error]boom')[0], { kind: 'error', text: 'boom', group: null, time: '2026-01-01T10:00:00.000Z' });
  });
});

describe('what the screens of GitHub Actions say when they cannot be read, and where they send the browser', () => {
  it('names each reason it knows, and says the rest plainly', () => {
    assert.deepEqual(['gh-missing', 'gh-auth', 'no-github-remote', 'not-found', 'rate-limited', 'other', undefined].map(errorTitle), [
      'The GitHub CLI is needed',
      'Sign in to GitHub',
      'No GitHub remote',
      'Not found on GitHub',
      'GitHub needs a pause',
      'GitHub Actions could not be read',
      'GitHub Actions could not be read',
    ]);
  });

  it('reads the state of a run or a job from its status and conclusion', () => {
    assert.equal(stateOf({ status: 'completed', conclusion: 'failure' }).bucket, 'failure');
    assert.equal(stateOf({ status: 'queued' }).bucket, 'queued');
  });

  it('gives a deployment the word of its status, its state when it has none, and no word when it has neither', () => {
    assert.deepEqual(deploymentState({ state: 'destroyed', status: '' }), { bucket: 'neutral', label: 'Destroyed' });
    assert.deepEqual(deploymentState({ state: 'pending', status: 'something_new' }), { bucket: 'neutral', label: 'Something new' });
    assert.deepEqual(deploymentState({ state: '', status: '' }), { bucket: 'neutral', label: '' });
  });

  it('keeps the address of a page of the repository on its own host', () => {
    assert.equal(githubUrl({ host: 'github.example.test', owner: 'demo', repo: 'app' }, 'actions/runs/7'), 'https://github.example.test/demo/app/actions/runs/7');
  });

  it('reads again as long as enough of the hourly budget is left', () => {
    const answer = (remaining) => ({ rate: { limit: 5000, remaining, resetAt: null } });
    assert.equal(pollDelay(answer(LOW_BUDGET), true), RUN_POLL_MS);
    assert.equal(pollDelay(answer(LOW_BUDGET - 1), true, true), false);
    assert.equal(pollDelay({ rate: null }, false, true), LIST_POLL_MS);
  });
});

describe('the warnings of the lists', () => {
  it("says when GitHub's hourly budget is nearly used, and until when", () => {
    assert.equal(lowBudgetText(null), null);
    assert.equal(lowBudgetText({ remaining: LOW_BUDGET, resetAt: null }), null);
    assert.equal(lowBudgetText({ remaining: 12, resetAt: null }), "GitHub's hourly budget for this account is almost used up (12 requests left): the view stops reading by itself until within the hour. Refresh still works.");
    const reset = new Date(2026, 0, 2, 9, 5).getTime();
    assert.match(lowBudgetText({ remaining: 12, resetAt: reset }), /until 09:05\./);
  });

  it('says why a workflow is disabled', () => {
    assert.match(disabledWorkflowText('disabled_inactivity'), /for at least 60 days/);
    assert.equal(disabledWorkflowText('disabled_fork'), 'Workflows are disabled in this fork.');
    assert.equal(disabledWorkflowText('disabled_manually'), 'This workflow was disabled manually.');
  });
});
