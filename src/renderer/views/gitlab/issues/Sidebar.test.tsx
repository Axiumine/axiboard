// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar of an issue's page: each section and its gear, the due date's form, the confidential mark, the merge requests,
// locking and deleting.
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('./pickers', () => ({ pickItems: vi.fn(), pickMilestone: vi.fn() }));
vi.mock('../../../ui/form-dialog', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../ui/form-dialog')>()), confirmDestructive: vi.fn() }));

import { ctxOf, flush, label, makeCtl, person, renderLive, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-issues-kit';
import type { HeadExtra, World } from '../../../../../testing/gitlab-issues-kit';
import { confirmDestructive } from '../../../ui/form-dialog';
import type { IssuesController } from './controller';
import { pickItems, pickMilestone } from './pickers';
import type { PickOptions } from './pickers';
import { Sidebar } from './Sidebar';
import { unchecked } from '../../../../../testing/stand-in';

let world: World;
let ctl: IssuesController;
beforeEach(() => {
  world = setUpWorld();
  ctl = makeCtl();
  vi.mocked(confirmDestructive).mockResolvedValue(true);
});
afterEach(() => {
  tearDownWorld();
  vi.clearAllMocks();
});

function draw(headExtra: HeadExtra = {}) {
  const ctx = ctxOf(ctl, { head: headExtra });
  const view = renderLive(ctl, () => <Sidebar ctx={ctx} />);
  const pick = (selector: string): HTMLElement => unchecked<HTMLElement>(view.container.querySelector(selector));
  const section = (name: string): HTMLElement => pick(`[data-side="${name}"]`);
  const gear = (name: string): HTMLElement => unchecked<HTMLElement>(section(name).querySelector('.pr-side-edit'));
  return { ...view, ctx, pick, section, gear };
}

const sent = (): Record<string, unknown> => unchecked<Record<string, unknown>>(world.api.editGitlabIssue.mock.lastCall?.[2]);

test('every section says what the issue holds, and nothing can be edited without the right to write', () => {
  const { container, section } = draw({ can: { write: false, delete: false } });
  expect([...container.querySelectorAll('.pr-side-head span')].map((span) => span.textContent)).toEqual(['Assignees', 'Labels', 'Milestone', 'Due date', 'Confidentiality', 'Merge requests']);
  expect(container.querySelector('.pr-side-edit')).toBeNull();
  expect(section('assignees').textContent).toContain('No one');
  expect(section('due date').textContent).toContain('No due date');
  expect(section('confidentiality').textContent).toBe('ConfidentialityNot confidential');
  expect(section('merge requests').textContent).toContain('None');
  expect(container.querySelector('.iss-admin')).toBeNull();
  expect(container.querySelector('.iss-created')?.textContent).toContain('Created');
});

test('an issue with a weight, a due date and a confidential mark says so', () => {
  const { section, container } = draw({ weight: 3, dueDate: '2027-02-01', confidential: true, createdAt: null, can: { write: false, delete: false } });
  expect(section('weight').textContent).toContain('3');
  expect(section('due date').textContent).toContain('2027-02-01');
  expect(section('confidentiality').textContent).toContain("Confidential: only the project's members can see it");
  expect(container.querySelector('.iss-created')).toBeNull();
});

test('the gears of assignees and labels open the popover with what is held, and what is chosen is saved', async () => {
  const { gear } = draw({ labels: [label('bug')], assignees: [person('ann', '10')] });
  fireEvent.click(gear('labels'));
  const labels = unchecked<PickOptions>(vi.mocked(pickItems).mock.lastCall?.[0]);
  expect(labels).toMatchObject({ side: 'labels', current: [label('bug')] });
  labels.done([{ id: 'ui', name: 'ui' }]);
  await flush();
  expect(sent()).toMatchObject({ kind: 'labels', add: ['ui'], remove: ['bug'] });
  fireEvent.click(gear('assignees'));
  const people = unchecked<PickOptions>(vi.mocked(pickItems).mock.lastCall?.[0]);
  expect(people.side).toBe('assignees');
  people.done([{ id: '10' }, { id: '20' }]);
  await flush();
  expect(sent()).toMatchObject({ kind: 'assignees', assigneeIds: ['10', '20'] });
});

test('the gear of the milestone picks one, or none', async () => {
  const { gear, ctx } = draw({ milestone: { id: '5', number: 1, title: 'v1', dueOn: null, state: 'active' } });
  fireEvent.click(gear('milestone'));
  const [pickedCtl, , current, done] = unchecked<[IssuesController, Element, { id: string }, (m: unknown) => void]>(vi.mocked(pickMilestone).mock.lastCall);
  expect([pickedCtl, current.id]).toEqual([ctl, '5']);
  done(null);
  await flush();
  expect(sent()).toEqual({ remote: 'origin', number: 7, kind: 'milestone' });
  expect(ctx.detail.editing).toBeNull();
});

test('the due date is edited in a form: saved, removed, or left', async () => {
  const { gear, pick, ctx } = draw({ dueDate: '2027-02-01' });
  fireEvent.click(gear('due date'));
  expect(ctx.detail.editing).toBe('due');
  const input = unchecked<HTMLInputElement>(pick('input[name="due"]'));
  expect(input.value).toBe('2027-02-01');
  fireEvent.change(input, { target: { value: '2027-03-04' } });
  fireEvent.submit(pick('form.iss-due'));
  await flush();
  expect(sent()).toMatchObject({ kind: 'due-date', dueDate: '2027-03-04' });
  ctx.detail.editing = 'due';
  ctl.bump();
  await flush();
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  await flush();
  expect(sent()).toEqual({ remote: 'origin', number: 7, kind: 'due-date' });
  ctx.detail.editing = 'due';
  ctl.bump();
  await flush();
  fireEvent.keyDown(pick('input[name="due"]'), { key: 'a' });
  expect(ctx.detail.editing).toBe('due');
  fireEvent.keyDown(pick('input[name="due"]'), { key: 'Escape' });
  expect(ctx.detail.editing).toBeNull();
  ctx.detail.editing = 'due';
  ctl.bump();
  await flush();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(ctx.detail.editing).toBeNull();
});

test('a due date form for an issue with none has no Remove, and an empty date is no date', async () => {
  const { gear, pick } = draw();
  fireEvent.click(gear('due date'));
  expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  expect(unchecked<HTMLInputElement>(pick('input[name="due"]')).value).toBe('');
  fireEvent.submit(pick('form.iss-due'));
  await flush();
  expect(sent()).toEqual({ remote: 'origin', number: 7, kind: 'due-date' });
});

test('the confidential mark is turned on or off by those who may write', async () => {
  draw();
  fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
  await flush();
  expect(sent()).toMatchObject({ kind: 'confidential', confidential: true });
  draw({ confidential: true });
  fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
  await flush();
  expect(sent()).toMatchObject({ kind: 'confidential', confidential: false });
});

test('the merge requests that mention the issue open in the browser', () => {
  const { section } = draw({
    relatedMergeRequests: [
      { number: 12, title: 'Fix it', url: 'https://gitlab.com/acme/widgets/-/merge_requests/12', state: 'merged', draft: false, author: 'bob' },
      { number: 13, title: 'Try', url: 'https://gitlab.com/acme/widgets/-/merge_requests/13', state: 'opened', draft: true, author: 'bob' },
    ],
  });
  expect(section('merge requests').textContent).toContain('!12 Fix itmerged');
  expect(section('merge requests').textContent).toContain('opened, draft');
  fireEvent.click(screen.getByRole('button', { name: '!12 Fix it' }));
  expect(world.api.openExternal).toHaveBeenCalledWith('https://gitlab.com/acme/widgets/-/merge_requests/12');
});

test('locking and unlocking, and deleting the issue after asking', async () => {
  draw();
  fireEvent.click(screen.getByRole('button', { name: 'Lock discussion' }));
  await flush();
  expect(sent()).toMatchObject({ kind: 'lock' });
  fireEvent.click(screen.getByRole('button', { name: 'Delete issue' }));
  await flush();
  expect(sent()).toMatchObject({ kind: 'delete', confirmed: true });
  draw({ locked: true, can: { delete: false } });
  fireEvent.click(screen.getByRole('button', { name: 'Unlock discussion' }));
  await flush();
  expect(sent()).toMatchObject({ kind: 'unlock' });
});

test('someone who may delete but not write sees only Delete', () => {
  draw({ can: { write: false, delete: true } });
  expect(screen.queryByRole('button', { name: 'Lock discussion' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Delete issue' })).not.toBeNull();
});
