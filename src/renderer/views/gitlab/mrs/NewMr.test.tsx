// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New merge request: the branches, the title, the templates, the description, the options, the sidebar, and creating it.
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../../ui/context-menu', () => ({ showContextMenu: vi.fn() }));
vi.mock('./pickers', () => ({ pickBranch: vi.fn(() => Promise.resolve()), pickLabels: vi.fn(), pickMilestone: vi.fn(() => Promise.resolve()), pickPeople: vi.fn() }));

import { showContextMenu } from '../../../ui/context-menu';
import { ann, bob, bug, flush, makeCtl, menuEntry, menuOf, menuText, renderLive, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import { emptyDraft } from './model';
import type { NewMrDraft } from './model';
import { NewMr, refusal } from './NewMr';
import { pickBranch, pickLabels, pickMilestone, pickPeople } from './pickers';
import { first, must } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

let world: World;
beforeEach(() => {
  world = setUpWorld();
  vi.clearAllMocks();
});
afterEach(() => {
  tearDownWorld();
  vi.restoreAllMocks();
});

function draw(extra: Partial<NewMrDraft> | null = {}) {
  const { ctl, data } = makeCtl();
  data.draft = extra === null ? null : Object.assign(emptyDraft('main'), { templates: [] }, extra);
  const go = vi.spyOn(ctl, 'go').mockImplementation(() => {});
  const view = renderLive(ctl, () => <NewMr ctl={ctl} data={ctl.data} />);
  return { ...view, ctl, go, draft: () => unchecked<NewMrDraft>(ctl.data.draft), pick: (selector: string): HTMLElement => unchecked<HTMLElement>(view.container.querySelector(selector)) };
}

describe('before it is ready', () => {
  test('says it is reading the templates', () => {
    expect(draw({ templates: null }).container.textContent).toContain('Reading the templates…');
    expect(draw(null).container.textContent).toContain('Reading the templates…');
  });

  test('Back shows the list', () => {
    const { pick, go } = draw();
    fireEvent.click(pick('#mr-back'));
    expect(go).toHaveBeenCalledWith({ kind: 'list' });
  });

  test('the line over the page shows a notice, and Dismiss clears it', () => {
    const { container, ctl } = draw();
    act(() => {
      ctl.notice({ kind: 'error', text: 'Nope' });
    });
    expect(container.querySelector('.wt-notice--error')?.textContent).toContain('Nope');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(ctl.data.notice).toBeNull();
  });
});

describe('the branches and the title', () => {
  test('say what is chosen, or ask for it', () => {
    const { pick } = draw({ source: 'feat/x' });
    expect([pick('#mr-source').textContent, pick('#mr-target').textContent]).toEqual(['From feat/x', 'main']);
    const bare = draw({ target: '' });
    expect([bare.pick('#mr-source').textContent, bare.pick('#mr-target').textContent]).toEqual(['Choose the source branch', 'Choose the target branch']);
  });

  test('choosing a source takes the title from its name when there is none; the target changes nothing else', () => {
    const { pick, draft } = draw();
    fireEvent.click(pick('#mr-source'));
    const first = vi.mocked(pickBranch).mock.lastCall?.[0];
    expect([first?.current, first?.head]).toEqual(['', 'Source branch']);
    first?.done('feat/add-widgets');
    expect([draft().source, draft().title]).toEqual(['feat/add-widgets', 'Add widgets']);
    fireEvent.click(pick('#mr-source'));
    vi.mocked(pickBranch).mock.lastCall?.[0].done('feat/other');
    expect([draft().source, draft().title]).toEqual(['feat/other', 'Add widgets']);
    fireEvent.click(pick('#mr-target'));
    const target = vi.mocked(pickBranch).mock.lastCall?.[0];
    expect([target?.current, target?.head]).toEqual(['main', 'Target branch']);
    target?.done('dev');
    expect(draft().target).toBe('dev');
  });

  test('the title is typed in a box', () => {
    const { pick, draft } = draw({ title: 'Start' });
    expect(unchecked<HTMLInputElement>(pick('#mr-new-title')).value).toBe('Start');
    fireEvent.change(pick('#mr-new-title'), { target: { value: 'Better' } });
    expect(draft().title).toBe('Better');
  });
});

describe('the templates', () => {
  test('none: no button', () => {
    expect(draw().container.querySelector('#mr-templates')).toBeNull();
  });

  test('a menu of them, and a choice puts its text in the description', async () => {
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true, text: '## What' });
    const { pick, container, draft } = draw({
      templates: [
        { name: 'Bug', path: '.gitlab/merge_request_templates/Bug.md' },
        { name: 'Feature', path: '.gitlab/merge_request_templates/Feature.md' },
      ],
      templatesRef: 'main',
    });
    fireEvent.click(pick('#mr-templates'));
    expect(menuOf(vi.mocked(showContextMenu)).map(menuText)).toEqual(['Start from a template', 'Bug', 'Feature']);
    menuEntry(vi.mocked(showContextMenu), 'Bug').onClick?.();
    await flush();
    expect(draft().description).toBe('## What');
    expect(must(container.querySelector<HTMLTextAreaElement>('textarea')).value).toBe('## What');
  });
});

describe('the options', () => {
  test('are boxes for the draft mark, squashing and the source branch', () => {
    const { container, draft } = draw();
    const boxes = unchecked<HTMLInputElement[]>([...container.querySelectorAll('.pr-status-update input')]);
    expect(boxes.map((box) => box.checked)).toEqual([false, false, false]);
    boxes.forEach((box) => fireEvent.click(box));
    expect([draft().draft, draft().squash, draft().removeSourceBranch]).toEqual([true, true, true]);
  });
});

describe('the sidebar', () => {
  test('shows the choices made, and each gear opens its picker and keeps what is chosen', () => {
    const { container, draft } = draw({ assignees: [ann], reviewers: [bob], labels: [bug] });
    expect(container.querySelector('[data-side="assignees"]')?.textContent).toContain('ann');
    expect(container.querySelector('[data-side="reviewers"]')?.textContent).toContain('bob');
    expect(container.querySelector('[data-side="labels"]')?.textContent).toContain('bug');
    expect(container.querySelector('[data-side="milestone"]')?.textContent).toContain('No milestone');
    const gear = (name: string): HTMLElement => first(container, `[data-side="${name}"] .pr-side-edit`);
    fireEvent.click(gear('assignees'));
    vi.mocked(pickPeople).mock.lastCall?.[0].done([bob]);
    expect(draft().assignees).toEqual([bob]);
    fireEvent.click(gear('reviewers'));
    vi.mocked(pickPeople).mock.lastCall?.[0].done([]);
    expect(draft().reviewers).toEqual([]);
    fireEvent.click(gear('labels'));
    vi.mocked(pickLabels).mock.lastCall?.[0].done([]);
    expect(draft().labels).toEqual([]);
    fireEvent.click(gear('milestone'));
    const milestone = { id: 4, iid: 1, title: '1.0', state: 'active', dueDate: null };
    vi.mocked(pickMilestone).mock.lastCall?.[3](milestone);
    expect(draft().milestone).toEqual(milestone);
  });
});

describe('creating it', () => {
  const fill = (draft: NewMrDraft) => Object.assign(draft, { source: 'feat/x', title: 'Add x' });

  test('what is wrong with a draft is said in words', () => {
    const base = emptyDraft('main');
    expect(refusal(base)).toBe('Choose the branch the merge request comes from.');
    expect(refusal({ ...base, source: 'a', target: '' })).toBe('Choose the branch it goes into.');
    expect(refusal({ ...base, source: 'main' })).toBe('The source and the target branch must differ.');
    expect(refusal({ ...base, source: 'a', title: '  ' })).toBe('Give the merge request a title.');
    expect(refusal({ ...base, source: 'a', title: 'T' })).toBeNull();
  });

  test('Create sends the draft with the description as written, and opens the page of the new merge request', async () => {
    world.api.editGitlabMergeRequest.mockResolvedValue({ ok: true, result: { iid: 33 } });
    const { container, draft, ctl, go } = draw();
    fill(draft());
    ctl.bump();
    fireEvent.change(must(container.querySelector<HTMLTextAreaElement>('textarea')), { target: { value: 'Why' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create merge request' }));
    await flush();
    expect(world.api.editGitlabMergeRequest).toHaveBeenCalledWith('p1', '/code/widgets', expect.objectContaining({ kind: 'create', sourceBranch: 'feat/x', targetBranch: 'main', title: 'Add x', description: 'Why' }));
    expect(go).toHaveBeenCalledWith({ kind: 'mr', iid: 33 });
  });

  test('a draft that is not ready is not sent, and says what is missing', async () => {
    const { container } = draw();
    fireEvent.click(screen.getByRole('button', { name: 'Create merge request' }));
    await flush();
    expect(container.querySelector('.pr-editor-error')?.textContent).toBe('Choose the branch the merge request comes from.');
    expect(world.api.editGitlabMergeRequest).not.toHaveBeenCalled();
  });

  test('a refusal of GitLab is shown in the editor, in its words or in plain ones', async () => {
    const { container, draft, ctl } = draw();
    fill(draft());
    ctl.bump();
    world.api.editGitlabMergeRequest.mockResolvedValueOnce({ error: 'Nope' });
    fireEvent.click(screen.getByRole('button', { name: 'Create merge request' }));
    await flush();
    expect(container.querySelector('.pr-editor-error')?.textContent).toBe('Nope');
    world.api.editGitlabMergeRequest.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByRole('button', { name: 'Create merge request' }));
    await flush();
    expect(container.querySelector('.pr-editor-error')?.textContent).toBe('GitLab did not create the merge request.');
  });

  test('Cancel shows the list, and the preview renders the description', async () => {
    const { container, go } = draw({ description: 'text' });
    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    await flush();
    expect(container.querySelector('.pr-editor-preview')?.innerHTML).toBe('<p>text</p>');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await flush();
    expect(go).toHaveBeenCalledWith({ kind: 'list' });
  });
});
