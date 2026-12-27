// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The new issue page: the templates to start from, the form, the sidebar's pickers, and creating the issue.
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { flush, makeCtl, renderLive, setUpWorld, tearDownWorld, PATH } from '../../../../testing/issues-kit';
import type { World } from '../../../../testing/issues-kit';
import { newIssueDraft } from './model';
import type { IssuesRepoData, NewIssueDraft } from './model';
import { NewIssue } from './NewIssue';
import { pickItems, pickMilestone } from './pickers';
import type { PickOptions } from './pickers';
import { instance, must } from '../../../../testing/must';

vi.mock('./pickers', () => ({ pickItems: vi.fn(), pickMilestone: vi.fn() }));

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(() => {
  tearDownWorld();
  vi.clearAllMocks();
});

const TEMPLATES = [
  { name: 'Bug report', title: '[Bug] ', about: 'Something is broken', body: '## Steps' },
  { name: 'Feature', title: '', about: 'An idea', body: '' },
];

function draw(draft: Partial<NewIssueDraft> | null, extra: Partial<IssuesRepoData> = {}) {
  const rig = makeCtl({ page: { kind: 'new' }, ...extra });
  if (draft) rig.data.draft = { ...newIssueDraft('R1'), ...draft };
  const view = renderLive(rig.ctl, () => <NewIssue ctl={rig.ctl} repo={rig.repo} data={rig.data} />);
  const pickEl = (selector: string): HTMLElement => must(view.container.querySelector<HTMLElement>(selector));
  return { ...view, ...rig, pickEl, title: (): HTMLInputElement => instance(pickEl('#iss-new-title'), HTMLInputElement), box: (): HTMLTextAreaElement => instance(pickEl('textarea'), HTMLTextAreaElement) };
}

const started = (extra: Partial<NewIssueDraft> = {}): Partial<NewIssueDraft> => ({ templates: [], started: true, ...extra });
const submit = async (): Promise<void> => {
  fireEvent.click(screen.getByRole('button', { name: 'Submit new issue' }));
  await flush();
};

describe('before the form', () => {
  test.each([
    ['no draft yet', null],
    ['a draft whose templates are not read', { templates: null }],
  ])('%s says the templates are being read', (_name, draft) => {
    expect(draw(draft).container.textContent).toContain('Reading the templates…');
  });

  test('no draft and a failure says why', () => {
    const { container } = draw(null, { error: 'Not signed in' });
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('Could not start a new issue');
    expect(container.textContent).toContain('Not signed in');
  });

  test('a draft hides the failure of the list behind it', () => {
    expect(draw({ templates: null }, { error: 'Old news' }).container.textContent).not.toContain('Old news');
  });

  test('Issues goes back to the list', () => {
    const { pickEl, data } = draw(null);
    fireEvent.click(pickEl('#iss-back'));
    expect(data.page).toEqual({ kind: 'list' });
  });

  test('the line over the page shows a notice, and Dismiss clears it', () => {
    const { container, data, ctl } = draw(null);
    act(() => {
      ctl.notice(PATH, { kind: 'ok', text: 'Created' });
    });
    expect(container.querySelector('.wt-notice--ok')?.textContent).toContain('Created');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(data.notice).toBeNull();
  });
});

describe('the templates', () => {
  test('are offered with a blank issue, and Cancel goes back to the list', () => {
    const { container, data } = draw({ templates: TEMPLATES });
    expect(container.querySelector('h3')?.textContent).toBe('Choose a template');
    expect([...container.querySelectorAll('.iss-template b')].map((name) => name.textContent)).toEqual(['Bug report', 'Feature', 'Open a blank issue']);
    expect(container.textContent).toContain('Something is broken');
    expect(container.querySelector('.is-error')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(data.page).toEqual({ kind: 'list' });
  });

  test('a failure to read them is told, and the blank issue is still there', () => {
    const { container } = draw({ templates: [], templatesError: 'No templates for you' });
    expect(container.querySelector('.is-error')?.textContent).toBe('No templates for you');
    expect(container.querySelector('#iss-blank')).not.toBeNull();
  });

  test('"Get started" opens the form with the template\'s title and text', () => {
    const { container, title, box, data } = draw({ templates: TEMPLATES });
    fireEvent.click(must(screen.getAllByRole('button', { name: 'Get started' }).at(0)));
    expect(data.draft?.started).toBe(true);
    expect(container.querySelector('h3')).toBeNull();
    expect(title().value).toBe('[Bug] ');
    expect(box().value).toBe('## Steps');
  });

  test('the blank issue opens an empty form', () => {
    const { pickEl, title, box } = draw({ templates: TEMPLATES, title: 'stale', body: 'stale' });
    fireEvent.click(pickEl('#iss-blank'));
    expect(title().value).toBe('');
    expect(box().value).toBe('');
  });
});

describe('the form', () => {
  test('keeps the title and the text as they are typed', () => {
    const { title, box, data } = draw(started());
    fireEvent.change(title(), { target: { value: 'It breaks' } });
    fireEvent.change(box(), { target: { value: 'When I click' } });
    expect(data.draft?.title).toBe('It breaks');
    expect(data.draft?.body).toBe('When I click');
  });

  test('Cancel goes back to the list', () => {
    const { container, data } = draw(started());
    fireEvent.click(must(container.querySelector<HTMLElement>('[data-editor-act="cancel"]')));
    expect(data.page).toEqual({ kind: 'list' });
  });

  test('the preview is asked of GitHub', async () => {
    const { pickEl, box } = draw(started());
    fireEvent.change(box(), { target: { value: 'Some **words**' } });
    fireEvent.click(pickEl('[data-mode="preview"]'));
    await flush();
    expect(world.api.renderPullRequestMarkdown).toHaveBeenCalledWith('p1', PATH, { text: 'Some **words**' });
  });

  test('Submit with no title asks for one, and asks nothing of GitHub', async () => {
    const { container } = draw(started({ title: '   ' }));
    await submit();
    expect(container.querySelector('.pr-editor-error')?.textContent).toBe('Give the issue a title.');
    expect(world.api.editIssue).not.toHaveBeenCalled();
  });

  test('Submit creates the issue with what was chosen, and opens its page', async () => {
    world.api.editIssue.mockResolvedValue({ ok: true, result: { createIssue: { issue: { number: 12 } } } });
    const { box, data } = draw(
      started({
        title: 'It breaks',
        labels: [{ id: 'L1', name: 'bug', color: 'd73a4a' }],
        assignees: [{ id: 'U1', login: 'ann', avatar: null }],
        milestone: { id: 'M1', number: 2, title: 'v2' },
      }),
    );
    fireEvent.change(box(), { target: { value: 'When I click' } });
    await submit();
    expect(world.api.editIssue).toHaveBeenCalledWith('p1', PATH, {
      kind: 'create',
      repositoryId: 'R1',
      title: 'It breaks',
      body: 'When I click',
      labelIds: ['L1'],
      assigneeIds: ['U1'],
      milestoneId: 'M1',
    });
    expect(data.page).toEqual({ kind: 'issue', number: 12 });
    expect(data.draft).toBeNull();
  });

  test("a refusal shows GitHub's words, or words of its own, and keeps the draft", async () => {
    const { container, data } = draw(started({ title: 'It breaks' }));
    world.api.editIssue.mockResolvedValue({ error: 'Validation failed' });
    await submit();
    expect(container.querySelector('.pr-editor-error')?.textContent).toBe('Validation failed');
    world.api.editIssue.mockResolvedValue({ ok: false });
    await submit();
    expect(container.querySelector('.pr-editor-error')?.textContent).toBe('GitHub did not create the issue.');
    expect(data.page).toEqual({ kind: 'new' });
    expect(data.draft?.title).toBe('It breaks');
  });
});

describe('the sidebar of the draft', () => {
  const pick = (index = 0): PickOptions => {
    const call = vi.mocked(pickItems).mock.calls.at(index);
    if (!call) throw new Error(`pickItems was not called ${index + 1} times`);
    return call[0];
  };

  test('says what is chosen, and nothing yet', () => {
    const { container } = draw(started());
    expect(container.textContent).toContain('No one');
    expect(container.textContent).toContain('None yet');
    expect(container.textContent).toContain('No milestone');
  });

  test('the assignees gear opens the picker, and what is chosen is shown', () => {
    const { ctl, data, container } = draw(started());
    const gear = screen.getByRole('button', { name: 'Edit assignees' });
    fireEvent.click(gear);
    expect(pick().side).toBe('assignees');
    expect(pick().anchor).toBe(gear);
    expect(pick().where).toEqual({ ctl, path: PATH });
    expect(pick().current).toEqual([]);
    act(() => {
      pick().done([{ id: 'U1', login: 'ann', avatar: null }]);
    });
    expect(data.draft?.assignees).toEqual([{ id: 'U1', login: 'ann', avatar: null }]);
    expect(container.querySelector('[data-side="assignees"] .pr-side-person')?.textContent).toBe('Aann');
  });

  test('the labels gear opens the picker with the labels held, and what is chosen is shown', () => {
    const { data, container } = draw(started({ labels: [{ id: 'L1', name: 'bug', color: 'd73a4a' }] }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit labels' }));
    expect(pick().side).toBe('labels');
    expect(pick().current).toEqual([{ id: 'L1', name: 'bug', color: 'd73a4a' }]);
    act(() => {
      pick().done([{ id: 'L2', name: 'ui', color: '0000ff' }]);
    });
    expect(data.draft?.labels).toEqual([{ id: 'L2', name: 'ui', color: '0000ff' }]);
    expect(container.querySelector('[data-side="labels"] .pr-label')?.textContent).toBe('ui');
  });

  test('the milestone gear asks for the milestones, and the one chosen is shown', () => {
    const { ctl, data, container } = draw(started());
    const gear = screen.getByRole('button', { name: 'Edit milestone' });
    fireEvent.click(gear);
    const milestoneCall = vi.mocked(pickMilestone).mock.calls.at(0);
    if (!milestoneCall) throw new Error('pickMilestone was not called');
    const [where, anchor, current, done] = milestoneCall;
    expect(where).toEqual({ ctl, path: PATH });
    expect(anchor).toBe(gear);
    expect(current).toBeNull();
    act(() => {
      done({ id: 'M1', number: 2, title: 'v2' });
    });
    expect(data.draft?.milestone).toEqual({ id: 'M1', number: 2, title: 'v2' });
    expect(container.querySelector('.iss-milestone')?.textContent).toBe('v2');
  });
});
