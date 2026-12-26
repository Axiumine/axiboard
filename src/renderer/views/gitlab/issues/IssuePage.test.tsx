// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's page: its title and header, the description and the timeline, the failure to read it, more notes, and the way back.
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { PATH, TARGET, ctxOf, event, flush, head, makeCtl, message, renderLive, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-issues-kit';
import type { HeadExtra, World } from '../../../../../testing/gitlab-issues-kit';
import type { IssuesController } from './controller';
import { IssuePage } from './IssuePage';
import type { IssueDetail } from './model';
import { unchecked } from '../../../../../testing/stand-in';

let world: World;
let ctl: IssuesController;
beforeEach(() => {
  world = setUpWorld();
  ctl = makeCtl({ view: { kind: 'issue', number: 7 } });
});
afterEach(tearDownWorld);

function draw(headExtra: HeadExtra | null = {}, detail: Partial<IssueDetail> = {}) {
  if (headExtra) ctxOf(ctl, { head: headExtra, detail });
  else Object.assign(ctl.detailOf(7), detail);
  const view = renderLive(ctl, () => <IssuePage ctl={ctl} repo={{ path: PATH }} target={TARGET} number={7} />);
  const pick = (selector: string): HTMLElement => unchecked<HTMLElement>(view.container.querySelector(selector));
  return { ...view, pick, detail: ctl.detailOf(7) };
}

const sent = (): Record<string, unknown> => unchecked<Record<string, unknown>>(world.api.editGitlabIssue.mock.lastCall?.[2]);

describe('before the issue is there', () => {
  test('it says it is reading', () => {
    expect(draw(null).pick('.git-loading').textContent).toBe('Reading the issue…');
  });

  test('a failure says why, and Try again reads the issue', async () => {
    const { pick } = draw(null, { error: 'GitLab is down' });
    expect(pick('.git-empty-state').textContent).toContain('GitLab is down');
    fireEvent.click(pick('#iss-retry'));
    await flush();
    expect(world.api.getGitlabIssue).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', number: 7, page: 1 });
  });
});

describe('the header', () => {
  test('the title with its number, the state, who opened it, how many comments, and the tools', () => {
    const { pick } = draw();
    expect(pick('.iss-title').textContent).toContain('Fix the cart #7');
    expect(pick('.iss-state').textContent).toBe('Open');
    expect(pick('.iss-header-line').textContent).toContain('ann opened this issue');
    expect(pick('.iss-header-line').textContent).toContain('2 comments');
    expect(pick('.iss-header-tools [data-act="copy-url"]')).not.toBeNull();
    expect(pick('.iss-confidential')).toBeNull();
  });

  test('a closed, confidential issue with one comment says so', () => {
    const { pick } = draw({ state: 'CLOSED', confidential: true, commentCount: 1 });
    expect(pick('.iss-state').textContent).toBe('Closed');
    expect(pick('.iss-confidential')).not.toBeNull();
    expect(pick('.iss-header-line').textContent).toContain('1 comment');
    expect(pick('.iss-header-line').textContent).not.toContain('1 comments');
  });
});

describe('the title', () => {
  test('Edit opens the form, Save sends the new title, and a refusal keeps it open', async () => {
    const { pick, detail } = draw();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(detail.editing).toBe('title');
    await flush();
    const input = unchecked<HTMLInputElement>(pick('input[name="title"]'));
    expect(input.value).toBe('Fix the cart');
    fireEvent.change(input, { target: { value: 'New title' } });
    world.api.editGitlabIssue.mockResolvedValueOnce({ error: 'No' });
    fireEvent.submit(pick('form.iss-title-edit'));
    await flush();
    expect(sent()).toMatchObject({ kind: 'title', title: 'New title' });
    expect(detail.editing).toBe('title');
    fireEvent.submit(pick('form.iss-title-edit'));
    await flush();
    expect(detail.editing).toBeNull();
  });

  test('Escape and Cancel leave the form; another key does not', async () => {
    const { pick, detail } = draw({}, { editing: 'title' });
    fireEvent.keyDown(pick('input[name="title"]'), { key: 'a' });
    expect(detail.editing).toBe('title');
    fireEvent.keyDown(pick('input[name="title"]'), { key: 'Escape' });
    expect(detail.editing).toBeNull();
    detail.editing = 'title';
    ctl.bump();
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(detail.editing).toBeNull();
  });

  test('there is no Edit for those who may not update the issue', () => {
    draw({ can: { update: false } });
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });
});

describe('the conversation', () => {
  test('the description, the notes and events, the box and the sidebar', () => {
    const { container } = draw({}, { items: [message('101', { body: 'A note' }), event('closed')] });
    expect(container.querySelectorAll('.pr-msg')).toHaveLength(2);
    expect(container.querySelector('.pr-event')).not.toBeNull();
    expect(container.querySelector('.pr-composer')).not.toBeNull();
    expect(container.querySelector('.pr-sidebar')).not.toBeNull();
  });

  test('the next notes are read with Load more, which waits while they are read', async () => {
    const { pick, detail } = draw({}, { nextPage: 2, page: 1 });
    expect(pick('#iss-timeline-more').textContent).toBe('Load more');
    fireEvent.click(pick('#iss-timeline-more'));
    await flush();
    expect(world.api.getGitlabIssue).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', number: 7, page: 2 });
    detail.loadingMore = true;
    detail.nextPage = 3;
    ctl.bump();
    await flush();
    expect(pick('#iss-timeline-more').textContent).toBe('Loading…');
    expect((unchecked<HTMLButtonElement>(pick('#iss-timeline-more'))).disabled).toBe(true);
  });

  test('no Load more at the end of the notes, and a failure to read more is told under them', () => {
    const { pick, container } = draw({}, { error: 'Page failed' });
    expect(container.querySelector('#iss-timeline-more')).toBeNull();
    expect(pick('.pr-conv-main .is-error').textContent).toBe('Page failed');
  });
});

describe('the top of the page', () => {
  test('Issues goes back to the list, Refresh reads the issue again and waits while it is read', async () => {
    const { pick, detail } = draw();
    fireEvent.click(pick('#iss-refresh'));
    await flush();
    expect(world.api.getGitlabIssue).toHaveBeenCalledTimes(1);
    detail.loading = true;
    ctl.bump();
    await flush();
    expect((unchecked<HTMLButtonElement>(pick('#iss-refresh'))).disabled).toBe(true);
    fireEvent.click(pick('#iss-back'));
    expect(ctl.data.view).toEqual({ kind: 'list' });
  });

  test('the line over the page shows a notice, and can be dismissed', async () => {
    draw();
    ctl.notice({ kind: 'error', text: 'GitLab said no' });
    await flush();
    expect(screen.getByText('GitLab said no')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(ctl.data.notice).toBeNull();
    expect(head().number).toBe(7);
  });
});
