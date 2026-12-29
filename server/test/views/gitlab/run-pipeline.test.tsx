// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Run pipeline": the branch or tag, the declared variables and one's own.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { unsavedOf } from '../../../src/ui/unsaved';
import { RunPipeline } from '../../../src/views/gitlab/run-pipeline';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { REF } from '../../support/forges';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { field } from './fixtures';

const DECLARED = [
  { key: 'ENV', value: 'dev', description: 'Where it goes', options: ['dev', 'prod'] },
  { key: 'NAME', value: 'x', description: '', options: [] },
];

const formOf = (ref: string, variables: unknown = DECLARED) => ({ ok: true, defaultBranch: 'main', branches: ['main', 'dev'], tags: ['v1'], ref, variables });

const byRef = (_project: unknown, _folder: unknown, params: unknown): unknown => {
  const ref = field(params, 'ref');
  return typeof ref === 'string' ? formOf(ref, []) : formOf('main');
};

interface Shown {
  readonly screen: Rendered;
  readonly link: FakeLink;
  readonly done: () => number;
  readonly sent: () => unknown[];
}

async function show(t: TestContext, form: unknown = byRef, edit: unknown = { ok: true }): Promise<Shown> {
  const link = createFakeLink({ 'get-gitlab-run-form': form, 'edit-gitlab-pipelines': edit });
  let count = 0;
  const screen = await renderInShell(<RunPipeline repo={REF} focused onDone={() => (count += 1)} />, createHosts(link, 'gitlab.pipelines', {}), { width: 140, height: 40 });
  t.after(() => screen.destroy());
  return { screen, link, done: () => count, sent: () => link.callsOf('edit-gitlab-pipelines').map((params) => params[2]) };
}

/** Writes a variable of one's own: its name, its value and its type. */
async function add(screen: Rendered, name: string, value: string, type: 'Variable' | 'File'): Promise<void> {
  await screen.press('ctrl+a');
  await screen.type(name);
  await screen.press('return');
  await screen.type(value);
  await screen.press('return');
  if (type === 'File') await screen.press('down');
  await screen.press('return');
}

test('the declared variables are sent as the form holds them, then the page is left', async (t) => {
  const { screen, sent, done } = await show(t);
  const frame = await screen.frame();
  assert.match(frame, /Run for: main \(ctrl\+f changes it\)/);
  assert.match(frame, /Where it goes/);
  assert.match(frame, /‹ dev ›/);
  await screen.press('ctrl+s');
  assert.deepEqual(sent(), [
    {
      kind: 'run',
      ref: 'main',
      variables: [
        { key: 'ENV', value: 'dev', variableType: 'env_var' },
        { key: 'NAME', value: 'x', variableType: 'env_var' },
      ],
    },
  ]);
  assert.equal(done(), 1);
});

test("one's own variables are added, replaced, and take the place of a declared one", async (t) => {
  const { screen, sent } = await show(t);
  await add(screen, 'NAME', 'mine', 'File');
  assert.match(await screen.frame(), /NAME=mine \(File\)/);
  await add(screen, 'NAME', 'other', 'Variable');
  const replaced = await screen.frame();
  assert.match(replaced, /NAME=other \(Variable\)/);
  assert.doesNotMatch(replaced, /NAME=mine/);
  await add(screen, 'B', 'b', 'Variable');
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), ['the variables of the pipeline']);
  await screen.press('ctrl+s');
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), []);
  assert.deepEqual(field(sent()[0], 'variables'), [
    { key: 'ENV', value: 'dev', variableType: 'env_var' },
    { key: 'NAME', value: 'other', variableType: 'env_var' },
    { key: 'B', value: 'b', variableType: 'env_var' },
  ]);
});

test('leaving a question, or a name with nothing in it, adds nothing', async (t) => {
  const { screen } = await show(t);
  await screen.press('ctrl+a', 'escape');
  await screen.press('ctrl+a');
  await screen.type('  ');
  await screen.press('return');
  await screen.press('ctrl+a');
  await screen.type('K');
  await screen.press('return', 'escape');
  await screen.press('ctrl+a');
  await screen.type('K');
  await screen.press('return', 'return', 'escape');
  const frame = await screen.frame();
  assert.doesNotMatch(frame, /\((File|Variable)\)/);
  assert.doesNotMatch(frame, /Add a variable|Type/);
});

test('a pipeline GitLab refuses keeps the page', async (t) => {
  const { screen, done } = await show(t, byRef, { ok: false, error: 'refused' });
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /Error: refused/);
  assert.equal(done(), 0);
});

test('a value that was changed is asked about before another branch takes its form', async (t) => {
  const { screen, link } = await show(t);
  await screen.press('right');
  assert.equal(unsavedOf(screen.hosts.unsaved).length, 1);
  await screen.press('ctrl+f', 'return', 'down', 'return');
  // The search read the form once more; the branch was not taken without a yes.
  assert.equal(link.callsOf('get-gitlab-run-form').length, 2);
});

test('ctrl+f searches the branches and tags, and reads the form of the one picked', async (t) => {
  const { screen, link } = await show(t);
  await screen.press('ctrl+f', 'escape');
  assert.equal(link.callsOf('get-gitlab-run-form').length, 1);
  await screen.press('ctrl+f');
  await screen.type('de');
  await screen.press('return');
  assert.deepEqual(link.callsOf('get-gitlab-run-form').at(-1)?.[2], { ref: 'main', query: 'de' });
  await screen.press('escape', 'ctrl+f', 'return');
  assert.match(await screen.frame(), /Branch or tag/);
  await screen.press('down', 'down', 'return');
  assert.deepEqual(link.callsOf('get-gitlab-run-form').at(-1)?.[2], { ref: 'v1' });
  assert.match(await screen.frame(), /Run for: v1/);
});

test('ctrl+f does nothing while the form is read, and says why when it cannot list the branches', async (t) => {
  const reading = await show(t, () => new Promise(() => undefined));
  await reading.screen.press('ctrl+f');
  const frame = await reading.screen.frame();
  assert.match(frame, /Loading/);
  assert.doesNotMatch(frame, /Branch or tag/);
  const broken = await show(t, { ok: true, ref: 'main', variables: [] });
  await broken.screen.press('ctrl+f', 'return');
  assert.match(await broken.screen.frame(), /Error: Cannot read/);
});

test('an answer with no variables shows no form', async (t) => {
  const { screen } = await show(t, { ok: true });
  const frame = await screen.frame();
  assert.match(frame, /Run pipeline/);
  assert.doesNotMatch(frame, /Run for/);
});
