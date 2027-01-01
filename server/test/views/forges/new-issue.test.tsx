// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The new issue page (src/views/forges/new-issue.tsx), with a service that is made up.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { IssuesView } from '../../../src/views/forges/issues';
import type { IssueService, IssueTemplates } from '../../../src/views/forges/issue-service';
import { createFakeLink } from '../../support/fake-link';
import { forgesAnswer } from '../../support/forges';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { fakeService } from './issue-fixtures';

const TARGET = { projectId: 'p1' };

async function show(t: TestContext, service: IssueService): Promise<Rendered> {
  const link = createFakeLink({ 'get-project-forges': forgesAnswer([{ path: '/work/repo', github: true }]), 'get-project-plan': {} });
  const screen = await renderInShell(<IssuesView service={service} target={TARGET} focused />, createHosts(link, 'issues', TARGET), { width: 140, height: 40 });
  t.after(() => screen.destroy());
  await screen.press('n');
  return screen;
}

const create: IssueTemplates['create'] = (draft) => ({ kind: 'create', ...draft });

const said = (screen: Rendered): string => screen.hosts.dialogs.notice.get()?.text ?? '';

test('the form takes the title, the description, the people, the labels and the milestone, and opens what it made', async (t) => {
  const read: number[] = [];
  const { service, edits } = fakeService({
    created: () => 9,
    read: (_link, _ref, number) => {
      read.push(number);
      return Promise.reject(new Error('Not read here.'));
    },
  });
  const screen = await show(t, service);
  await screen.press('return');
  await screen.type('  Crash ');
  await screen.press('return');
  assert.match(await screen.frame(), /Crash/);

  await screen.press('down', 'return');
  await screen.type('It crashes.');
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /It crashes\./);

  await screen.press('down', 'return');
  await screen.click('[ ] bug');
  await screen.click('Done');
  await screen.press('down', 'return');
  await screen.click('[ ] ui');
  await screen.click('Done');
  await screen.press('down', 'return');
  await screen.press('down', 'return');
  const frame = await screen.frame();
  assert.match(frame, /Submit new issue/);
  assert.doesNotMatch(frame, /Confidential/);

  await screen.press('ctrl+s');
  assert.deepEqual(edits, [{ kind: 'create', title: 'Crash', body: 'It crashes.', labels: ['l2'], assignees: ['l1'], milestone: 'l1', confidential: false }]);
  assert.deepEqual(read, [9]);
});

test('an issue with no title is not made, and what is left stays as it was', async (t) => {
  const { service, edits } = fakeService();
  const screen = await show(t, service);
  await screen.press('ctrl+s');
  assert.equal(said(screen), 'A title cannot be empty.');
  await screen.press('return');
  await screen.press('escape');
  assert.match(await screen.frame(), /Required/);
  await screen.press('down', 'return');
  await screen.press('escape');
  assert.match(await screen.frame(), /Describe the issue/);
  await screen.press('down', 'return');
  await screen.press('escape');
  assert.match(await screen.frame(), /No one/);
  assert.deepEqual(edits, []);
});

test('a confidential issue is asked for where the forge has it, and one the forge refuses keeps its words', async (t) => {
  const { service } = fakeService({ confidential: true, submit: 'Create issue', edit: () => Promise.resolve({ error: 'Not allowed.' }) });
  const screen = await show(t, service);
  assert.match(await screen.frame(), /Confidential/);
  await screen.press('down', 'down', 'down', 'down', 'down', 'return');
  assert.match(await screen.frame(), /This issue is confidential/);
  await screen.press('home', 'return');
  await screen.type('Crash');
  await screen.press('return');
  await screen.press('end', 'return');
  assert.equal(said(screen), 'Not allowed.');
  assert.match(await screen.frame(), /Crash/);
});

test('an issue made with no number goes back to the list', async (t) => {
  const { service } = fakeService();
  const screen = await show(t, service);
  await screen.press('return');
  await screen.type('Crash');
  await screen.press('return');
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /No issues\./);
});

const TEMPLATES = [
  { name: 'Bug', title: 'Bug: ', about: 'Something is wrong', body: 'Steps' },
  { name: 'Idea', title: 'Idea: ', about: 'Something new', body: 'Why' },
];

test('a template is chosen first, a blank issue too, and ctrl+x starts over', async (t) => {
  const { service } = fakeService({ templates: () => Promise.resolve({ templates: TEMPLATES, create }) });
  const screen = await show(t, service);
  const chooser = await screen.frame();
  for (const words of ['Choose a template', 'Something is wrong', 'Open a blank issue']) assert.ok(chooser.includes(words), words);
  await screen.press('down', 'return');
  assert.match(await screen.frame(), /Idea: /);
  assert.match(await screen.frame(), /Why/);
  await screen.press('ctrl+x');
  assert.match(await screen.frame(), /Choose a template/);
  await screen.press('end', 'return');
  assert.match(await screen.frame(), /Required/);
});

test('what was written is thrown away by ctrl+x only after a yes', async (t) => {
  const { service } = fakeService({ templates: () => Promise.resolve({ templates: TEMPLATES, create }) });
  const screen = await show(t, service);
  await screen.press('return', 'return');
  await screen.type('of the door');
  await screen.press('return');
  await screen.press('ctrl+x');
  assert.match(await screen.frame(), /Start over\?[\s\S]*The title and the description you wrote are thrown away\./);
  await screen.press('n');
  assert.match(await screen.frame(), /Bug: of the door/);
  await screen.press('ctrl+x', 'y');
  assert.match(await screen.frame(), /Choose a template/);
});

test('an issue already written goes on with no question', async (t) => {
  const { service } = fakeService({ templates: () => Promise.resolve({ templates: TEMPLATES, create }) });
  const screen = await show(t, service);
  await screen.press('return');
  await screen.press('escape');
  await screen.press('n');
  const frame = await screen.frame();
  assert.doesNotMatch(frame, /Choose a template/);
  assert.match(frame, /Bug: /);
});

test('templates that cannot be read are said, and so is a list that cannot', async (t) => {
  const broken = fakeService({ templates: () => Promise.reject(new Error('No templates.')) });
  const screen = await show(t, broken.service);
  assert.match(await screen.frame(), /Error: No templates\./);
  const noList = fakeService({ options: () => Promise.reject(new Error('No list.')) });
  const other = await show(t, noList.service);
  await other.press('down', 'down', 'return');
  assert.equal(said(other), 'No list.');
});

test('an issue made after the form was left takes no other page’s place', async (t) => {
  let answer = (): void => undefined;
  const { service } = fakeService({
    created: () => 9,
    edit: () =>
      new Promise((resolve) => {
        answer = () => resolve({ ok: true });
      }),
  });
  const screen = await show(t, service);
  await screen.press('return');
  await screen.type('Crash');
  await screen.press('return');
  await screen.press('ctrl+s');
  await screen.press('escape');
  assert.match(await screen.frame(), /No issues\./);
  await screen.run(() => answer());
  assert.match(await screen.frame(), /No issues\./);
  assert.equal(said(screen), 'Issue created.');
});

test('no control character of a template reaches the form', async (t) => {
  const { service, edits } = fakeService({ templates: () => Promise.resolve({ templates: [{ name: 'Bug', title: 'Bug\u001b[31m: x', about: '', body: 'one\r\ntwo\u0007' }], create }) });
  const screen = await show(t, service);
  await screen.press('return');
  await screen.press('ctrl+s');
  assert.deepEqual(edits, [{ kind: 'create', title: 'Bug: x', body: 'one\ntwo', labels: [], assignees: [], milestone: '', confidential: false }]);
});

test('the joiners of an emoji in a template stay in the issue, and it still counts as untouched', async (t) => {
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
  const { service, edits } = fakeService({ templates: () => Promise.resolve({ templates: [{ name: 'Bug', title: family, about: '', body: family }], create }) });
  const screen = await show(t, service);
  await screen.press('return');
  await screen.press('ctrl+x');
  assert.match(await screen.frame(), /Choose a template/);
  await screen.press('return');
  await screen.press('ctrl+s');
  assert.deepEqual(edits, [{ kind: 'create', title: family, body: family, labels: [], assignees: [], milestone: '', confidential: false }]);
});
