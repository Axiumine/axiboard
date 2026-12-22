// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The new issue page: the templates to start from, the form, its sidebar, and creating the issue.
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('./pickers', () => ({ pickItems: vi.fn(), pickMilestone: vi.fn() }));

import { TARGET, flush, label, makeCtl, person, renderLive, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-issues-kit';
import type { World } from '../../../../../testing/gitlab-issues-kit';
import type { IssuesController } from './controller';
import { newIssueDraft } from './model';
import type { NewIssueDraft } from './model';
import { NewIssue } from './NewIssue';
import { pickItems, pickMilestone } from './pickers';
import type { PickOptions } from './pickers';
import { first, must } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

let world: World;
let ctl: IssuesController;
beforeEach(() => {
  world = setUpWorld();
  ctl = makeCtl({ view: { kind: 'new' } });
});
afterEach(() => { tearDownWorld(); vi.clearAllMocks(); });

function draw(draft: Partial<NewIssueDraft> | null = { templates: [], started: true }) {
  ctl.data.draft = draft && { ...newIssueDraft(), ...draft };
  const view = renderLive(ctl, () => <NewIssue ctl={ctl} target={TARGET} />);
  const pickEl = (selector: string): HTMLElement => unchecked<HTMLElement>(view.container.querySelector(selector));
  return { ...view, pickEl };
}

const sent = (): Record<string, unknown> => unchecked<Record<string, unknown>>(world.api.editGitlabIssue.mock.lastCall?.[2]);

describe('before there is a form', () => {
  test('it reads the templates', () => {
    expect(draw({ templates: null }).pickEl('.git-loading').textContent).toBe('Reading the templates…');
  });

  test('with no draft and an error, it says it could not start; with no error it reads', () => {
    ctl.data.error = 'Broke';
    const { pickEl } = draw(null);
    expect(pickEl('.git-empty-title').textContent).toBe('Could not start a new issue');
    ctl.data.error = null;
    expect(draw(null).pickEl('.git-loading')).not.toBeNull();
  });
});

describe('the templates', () => {
  const templates = [{ name: 'Bug', title: 'Bug: ', about: 'Report a bug', body: '## Steps' }];

  test('are offered, with a blank issue, and one starts the form with its text', async () => {
    const { container, pickEl } = draw({ templates, started: false, templatesError: 'Some could not be read' });
    expect(container.querySelector('.iss-templates h3')?.textContent).toBe('Choose a template');
    expect(container.textContent).toContain('Some could not be read');
    expect(container.textContent).toContain('Report a bug');
    fireEvent.click(screen.getByRole('button', { name: 'Get started' }));
    await flush();
    expect(ctl.data.draft).toMatchObject({ started: true, title: 'Bug: ', body: '## Steps' });
    expect((unchecked<HTMLInputElement>(pickEl('#iss-new-title'))).value).toBe('Bug: ');
  });

  test('the blank issue starts the form empty; Cancel goes back to the list', async () => {
    const { pickEl } = draw({ templates, started: false, title: 'old', body: 'old' });
    fireEvent.click(pickEl('#iss-blank'));
    await flush();
    expect(ctl.data.draft).toMatchObject({ started: true, title: '', body: '' });
    ctl.data.draft = { ...newIssueDraft(), templates, started: false };
    ctl.bump();
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(ctl.data.view).toEqual({ kind: 'list' });
  });
});

describe('the form', () => {
  test('a title and a text are kept in the draft as they are typed', () => {
    const { pickEl } = draw();
    fireEvent.change(pickEl('#iss-new-title'), { target: { value: 'New thing' } });
    fireEvent.change(pickEl('textarea'), { target: { value: 'It breaks' } });
    expect(ctl.data.draft).toMatchObject({ title: 'New thing', body: 'It breaks' });
  });

  test('Create issue needs a title, and then creates the issue and opens its page', async () => {
    const { pickEl, container } = draw();
    fireEvent.change(pickEl('textarea'), { target: { value: 'It breaks' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create issue' }));
    await flush();
    expect(container.textContent).toContain('Give the issue a title.');
    expect(world.api.editGitlabIssue).not.toHaveBeenCalled();
    fireEvent.change(pickEl('#iss-new-title'), { target: { value: 'New thing' } });
    world.api.editGitlabIssue.mockResolvedValueOnce({ error: 'No' });
    fireEvent.click(screen.getByRole('button', { name: 'Create issue' }));
    await flush();
    expect(container.textContent).toContain('No');
    world.api.editGitlabIssue.mockResolvedValueOnce({});
    fireEvent.click(screen.getByRole('button', { name: 'Create issue' }));
    await flush();
    expect(container.textContent).toContain('GitLab did not create the issue.');
    world.api.editGitlabIssue.mockResolvedValueOnce({ ok: true, result: { iid: 9 } });
    fireEvent.click(screen.getByRole('button', { name: 'Create issue' }));
    await flush();
    expect(sent()).toMatchObject({ kind: 'create', title: 'New thing', body: 'It breaks' });
    expect(ctl.data.view).toEqual({ kind: 'issue', number: 9 });
  });

  test('Cancel goes back to the list; Back too', () => {
    draw();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(ctl.data.view).toEqual({ kind: 'list' });
    ctl.data.view = { kind: 'new' };
    fireEvent.click(screen.getByRole('button', { name: 'Issues' }));
    expect(ctl.data.view).toEqual({ kind: 'list' });
  });

  test('the line over the page shows a notice, and can be dismissed', async () => {
    draw();
    ctl.notice({ kind: 'error', text: 'GitLab said no' });
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(ctl.data.notice).toBeNull();
  });
});

describe('its sidebar', () => {
  test('shows what the draft holds, and the gears pick assignees, labels and the milestone', async () => {
    const { container } = draw({ templates: [], started: true, labels: [label('bug')], assignees: [person('ann', '10')] });
    expect(container.querySelector('[data-side="labels"]')?.textContent).toContain('bug');
    expect(container.querySelector('[data-side="assignees"]')?.textContent).toContain('ann');
    fireEvent.click(first(container, '[data-side="labels"] .pr-side-edit'));
    const labels = unchecked<PickOptions>(vi.mocked(pickItems).mock.lastCall?.[0]);
    labels.done([{ id: 'ui', name: 'ui' }]);
    expect(ctl.data.draft?.labels).toEqual([{ id: 'ui', name: 'ui' }]);
    fireEvent.click(first(container, '[data-side="assignees"] .pr-side-edit'));
    (unchecked<PickOptions>(vi.mocked(pickItems).mock.lastCall?.[0])).done([{ id: '20' }]);
    expect(ctl.data.draft?.assignees).toEqual([{ id: '20' }]);
    fireEvent.click(first(container, '[data-side="milestone"] .pr-side-edit'));
    const [, , current, done] = unchecked<[unknown, unknown, unknown, (m: unknown) => void]>(vi.mocked(pickMilestone).mock.lastCall);
    expect(current).toBeNull();
    done({ id: '5', title: 'v1' });
    await flush();
    expect(ctl.data.draft?.milestone).toEqual({ id: '5', title: 'v1' });
  });

  test('the issue can be made confidential', async () => {
    const { container } = draw();
    const box = must(container.querySelector<HTMLInputElement>('.iss-confidential-box input'));
    fireEvent.click(box);
    expect(ctl.data.draft?.confidential).toBe(true);
    await flush();
    fireEvent.click(box);
    expect(ctl.data.draft?.confidential).toBe(false);
  });
});
