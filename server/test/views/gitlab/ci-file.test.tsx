// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CI file at a ref, with GitLab's check of it.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { CiFile } from '../../../src/views/gitlab/ci-file';
import { createFakeLink } from '../../support/fake-link';
import { REF } from '../../support/forges';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { field } from './fixtures';

const read = (over: Record<string, unknown> = {}) => ({ ok: true, path: '.gitlab-ci.yml', ref: 'main', defaultBranch: 'main', text: 'stages: [build]', note: null, lint: null, lintError: null, ...over });

async function show(t: TestContext, answer: unknown): Promise<Rendered> {
  const screen = await renderInShell(<CiFile repo={REF} focused />, createHosts(createFakeLink({ 'get-gitlab-ci-file': answer }), 'gitlab.pipelines', {}), { width: 100, height: 24 });
  t.after(() => screen.destroy());
  return screen;
}

const lint = (valid: boolean, errors: string[], warnings: string[]) => ({ valid, errors, warnings, includes: [], mergedYaml: null });

test('a valid file shows its text and its warnings', async (t) => {
  const screen = await show(t, read({ lint: lint(true, [], ['job may run twice']) }));
  const frame = await screen.frame();
  for (const part of [/\.gitlab-ci\.yml · at main/, /GitLab says this CI\/CD configuration is valid\./, /job may run twice/, /stages: \[build]/]) assert.match(frame, part);
});

test('a file that is not valid shows its errors', async (t) => {
  const screen = await show(t, read({ lint: lint(false, ['jobs config should contain at least one job'], []) }));
  const frame = await screen.frame();
  assert.match(frame, /GitLab says this CI\/CD configuration is not valid\./);
  assert.match(frame, /at least one job/);
});

test('a check that failed says why, and no check says nothing', async (t) => {
  const failed = await show(t, read({ lintError: 'lint is not allowed' }));
  assert.match(await failed.frame(), /GitLab could not check the file: lint is not allowed/);
  const none = await show(t, read());
  const frame = await none.frame();
  assert.match(frame, /stages/);
  assert.doesNotMatch(frame, /GitLab says|not allowed/);
});

test('a file that cannot be read says why', async (t) => {
  const noted = await show(t, read({ text: null, note: 'The file is not there.' }));
  assert.match(await noted.frame(), /The file is not there\./);
  const bare = await show(t, read({ text: null }));
  assert.match(await bare.frame(), /There is no file to show\./);
});

test('an answer with no file shows nothing', async (t) => {
  const screen = await show(t, { ok: true });
  assert.doesNotMatch(await screen.frame(), /gitlab-ci|could not be read/);
});

test('the merged YAML shows in place of the file, with what it includes', async (t) => {
  const checked = { valid: true, errors: [], warnings: [], includes: [{ type: 'local', location: 'ci/build.yml' }], mergedYaml: 'merged: true' };
  const screen = await show(t, read({ lint: checked }));
  const file = await screen.frame();
  assert.match(file, /Includes: ci\/build\.yml \(local\)/);
  assert.match(file, /stages: \[build]/);
  await screen.press('v');
  const merged = await screen.frame();
  assert.match(merged, /Merged YAML \(v shows the file\)/);
  assert.match(merged, /merged: true/);
  await screen.press('v');
  assert.match(await screen.frame(), /The file \(v shows the merged YAML\)/);
});

test('another branch or tag is written, and r reads it again', async (t) => {
  const link = createFakeLink({ 'get-gitlab-ci-file': read() });
  const screen = await renderInShell(<CiFile repo={REF} focused />, createHosts(link, 'gitlab.pipelines', {}), { width: 100, height: 24 });
  t.after(() => screen.destroy());
  await screen.press('b', 'escape', 'b');
  await screen.type(' v2 ');
  await screen.press('return');
  assert.match(String(field(link.callsOf('get-gitlab-ci-file').at(-1)?.[2], 'ref')), /v2$/);
  await screen.press('r');
  assert.equal(link.callsOf('get-gitlab-ci-file').length, 3);
});

test('a file that could not be read is asked for at another branch all the same', async (t) => {
  const link = createFakeLink({ 'get-gitlab-ci-file': { error: 'No such project' } });
  const screen = await renderInShell(<CiFile repo={REF} focused />, createHosts(link, 'gitlab.pipelines', {}), { width: 100, height: 24 });
  t.after(() => screen.destroy());
  await screen.press('b');
  await screen.type('dev');
  await screen.press('return');
  assert.deepEqual(link.callsOf('get-gitlab-ci-file').at(-1)?.[2], { ref: 'dev' });
});
