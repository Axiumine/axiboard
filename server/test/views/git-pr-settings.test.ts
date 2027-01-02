// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Pull Request Creation among a repository's settings.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { offeredTo, prFields, prPatch, prProblem } from '../../src/views/git/pr-settings';

const OFFERED = offeredTo(['origin', 'fork'], { customPullRequestProviders: [{ name: 'Corp', templateUrl: 'https://example.com/$4' }, { name: 'broken' }] });

const values = (config: RepoConfig, over: Record<string, string> = {}) => ({ ...Object.fromEntries(prFields(config, OFFERED).map((field) => [field.id, field.value])), ...over });

test('the fields start from what is saved', () => {
  const saved = { pullRequestProvider: { kind: 'gitlab', sourceRemote: 'gone', destBranch: 'next' } };
  const fields = prFields(saved, OFFERED);
  assert.deepEqual(
    fields.map((field) => field.value),
    ['gitlab', '', 'gone', 'origin', 'next'],
  );
  assert.match(JSON.stringify(fields[2]), /"gone".*"origin".*"fork"/);
  // A repository's file may hold anything where the provider goes.
  const unread: RepoConfig = {};
  Reflect.set(unread, 'pullRequestProvider', 'x');
  assert.deepEqual(
    prFields(unread, offeredTo([], {})).map((field) => field.value),
    ['', '', '', '', 'main'],
  );
  assert.deepEqual(OFFERED.providers.length, 1);
});

test('the destination starts on the checked-out branch, as on the desktop', () => {
  assert.equal(prFields({}, offeredTo(['origin'], {}, 'develop'))[4]?.value, 'develop');
});

test('nothing changed saves nothing, no provider takes it away', () => {
  assert.deepEqual(prPatch({}, values({}), OFFERED), {});
  assert.equal(prProblem({}, values({}), OFFERED), '');
  assert.deepEqual(prPatch({}, {}, OFFERED), {});
  const saved = { pullRequestProvider: { kind: 'github' } };
  assert.deepEqual(prPatch(saved, values(saved, { prKind: '' }), OFFERED), { pullRequestProvider: null });
  assert.equal(prProblem(saved, values(saved, { prKind: '' }), OFFERED), '');
});

test('a provider is saved with its remotes and branch, a custom one with its address', () => {
  assert.deepEqual(prPatch({}, { prKind: 'github' }, OFFERED), { pullRequestProvider: { kind: 'github', sourceRemote: 'origin', destRemote: 'origin', destBranch: 'main' } });
  assert.deepEqual(prPatch({}, values({}, { prKind: 'custom', prCustom: 'Corp' }), OFFERED), { pullRequestProvider: { kind: 'custom', sourceRemote: 'origin', destRemote: 'origin', destBranch: 'main', name: 'Corp', templateUrl: 'https://example.com/$4' } });
});

test('what is missing is said in the words of the desktop', () => {
  assert.equal(prProblem({}, values({}, { prKind: 'github', prBranch: ' ' }), OFFERED), 'Destination Branch is required.');
  assert.match(prProblem({}, values({}, { prKind: 'custom' }), OFFERED), /Select a custom provider/);
  assert.equal(prProblem({}, values({}, { prKind: 'github' }), OFFERED), '');
});
