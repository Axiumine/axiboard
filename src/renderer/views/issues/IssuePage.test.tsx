// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's page: reading it, a failure, the header and its editable title, the timeline with its pages, and the line over it.
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { ctxOf, event, flush, head, makeCtl, message, renderLive, setUpWorld, tearDownWorld, timeline, PATH } from '../../../../testing/issues-kit';
import type { HeadExtra, World } from '../../../../testing/issues-kit';
import type { IssueDetail } from './model';
import { IssuePage } from './IssuePage';

let world: World;
beforeEach(() => { world = setUpWorld(); });
afterEach(tearDownWorld);

function draw(headExtra: HeadExtra | null = {}, detail: Partial<IssueDetail> = {}) {
  const rig = makeCtl({ page: { kind: 'issue', number: 7 } });
  if (headExtra) ctxOf(rig.ctl, { head: headExtra, detail });
  else Object.assign(rig.ctl.detailOf(PATH, 7), detail);
  const view = renderLive(rig.ctl, () => <IssuePage ctl={rig.ctl} repo={rig.repo} data={rig.data} number={7} />);
  const $ = (selector: string): HTMLElement => view.container.querySelector(selector) as HTMLElement;
  return { ...view, ...rig, $, detail: rig.ctl.detailOf(PATH, 7) };
}

describe('reading and failing', () => {
  test('says the issue is being read, with Back and Refresh in place', () => {
    const { container, $ } = draw(null);
    expect(container.textContent).toContain('Reading the issue…');
    expect($('#iss-back').textContent).toBe('Issues');
    expect($('#iss-refresh')).not.toBeNull();
    expect(container.querySelector('.iss-header')).toBeNull();
  });

  test('a failure says why, and Try again reads the issue again', async () => {
    const { container, $ } = draw(null, { error: 'Not found' });
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('Could not read the issue');
    expect(container.textContent).toContain('Not found');
    fireEvent.click($('#iss-retry'));
    await flush();
    expect(world.api.getIssue).toHaveBeenCalledWith('p1', PATH, { number: 7 });
    expect(container.querySelector('.iss-header')).not.toBeNull();
    expect(container.querySelector('#iss-retry')).toBeNull();
  });
});

describe('the header', () => {
  test('has the title with its number, the state, who opened it and the comment count', () => {
    const { $ } = draw({ commentCount: 1 });
    expect($('.iss-title').textContent).toContain('Fix the cart');
    expect($('.iss-title .pr-number').textContent).toBe(' #7');
    expect($('.iss-state').textContent).toBe('Open');
    expect($('.iss-header-line').textContent).toContain('ann opened this issue');
    expect($('.iss-header-line').textContent).toContain('1 comment');
    expect($('.iss-header-line').textContent).not.toContain('1 comments');
  });

  test('says how many comments there are', () => {
    expect(draw({ commentCount: 4 }).$('.iss-header-line').textContent).toContain('4 comments');
  });

  test('a closed issue says so, and has the tools of its address and Start', () => {
    const { $ } = draw({ state: 'CLOSED', stateReason: 'NOT_PLANNED' });
    expect($('.iss-state').textContent).toBe('Closed as not planned');
    expect($('.iss-header-tools [data-act="browser"]')).not.toBeNull();
    expect($('.iss-header-tools .ws-item-start')).not.toBeNull();
  });

  test('draws the description first, the timeline after it, then the box and the sidebar', () => {
    const { container } = draw({}, { items: [event('closed')] });
    expect(container.querySelector('.pr-conv-main > .pr-msg')?.getAttribute('data-msg')).toBe('I1');
    expect(container.querySelector('.pr-conv-main .pr-timeline .pr-event')).not.toBeNull();
    expect(container.querySelector('.pr-conv-main .pr-composer')).not.toBeNull();
    expect(container.querySelector('.pr-conv .pr-sidebar')).not.toBeNull();
  });
});

describe('the title', () => {
  test('has Edit only for those who may update the issue', () => {
    expect(draw({ can: { update: false } }).container.querySelector('.iss-title button')).toBeNull();
    const { container } = draw();
    expect(container.querySelector('.iss-title button')?.textContent).toBe('Edit');
  });

  test('Edit opens a field with the title; Save sends what is in it and ends the edit', async () => {
    const { $, container, detail } = draw();
    fireEvent.click($('.iss-title button'));
    expect(detail.editing).toBe('title');
    const input = container.querySelector('input[name="title"]') as HTMLInputElement;
    expect(input.value).toBe('Fix the cart');
    expect(input.maxLength).toBe(256);
    input.value = 'Fix the basket';
    fireEvent.submit(container.querySelector('form.iss-title-edit') as HTMLElement);
    await flush();
    expect(world.api.editIssue).toHaveBeenCalledWith('p1', PATH, { kind: 'title', issueId: 'I1', title: 'Fix the basket' });
    expect(detail.editing).toBeNull();
    expect(container.querySelector('form')).toBeNull();
  });

  test('Cancel and Escape end the edit; another key does not', () => {
    const { $, container, detail } = draw();
    fireEvent.click($('.iss-title button'));
    const input = container.querySelector('input[name="title"]') as HTMLInputElement;
    fireEvent.keyDown(input, { key: 'a' });
    expect(detail.editing).toBe('title');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(detail.editing).toBeNull();
    fireEvent.click($('.iss-title button'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(detail.editing).toBeNull();
    expect(container.querySelector('form')).toBeNull();
  });
});

describe('the timeline\'s pages', () => {
  test('has no Load more when it is all there', () => {
    expect(draw().container.querySelector('#iss-timeline-more')).toBeNull();
  });

  test('Load more reads the next page after the cursor and adds it', async () => {
    const { $, container } = draw({}, { hasNextPage: true, endCursor: 'c1', items: [message('C1')] });
    world.api.getIssue.mockResolvedValue({ ok: true, issue: head(), timeline: timeline([message('C2')], { hasNextPage: false }) });
    expect($('#iss-timeline-more').textContent).toBe('Load more');
    fireEvent.click($('#iss-timeline-more'));
    await flush();
    expect(world.api.getIssue).toHaveBeenCalledWith('p1', PATH, { number: 7, after: 'c1' });
    expect([...container.querySelectorAll('.pr-timeline .pr-msg')].map(node => node.getAttribute('data-msg'))).toEqual(['C1', 'C2']);
    expect(container.querySelector('#iss-timeline-more')).toBeNull();
  });

  test('says it is loading, and is off, while the next page is read', () => {
    const { $ } = draw({}, { hasNextPage: true, loadingMore: true });
    expect($('#iss-timeline-more').textContent).toBe('Loading…');
    expect(($('#iss-timeline-more') as HTMLButtonElement).disabled).toBe(true);
  });

  test('a page that could not be read says so under the timeline', () => {
    expect(draw({}, { error: 'HTTP 502' }).$('.pr-conv-main .is-error').textContent).toBe('HTTP 502');
  });
});

describe('the buttons over the page', () => {
  test('Issues goes back to the list', () => {
    const { $, data } = draw();
    fireEvent.click($('#iss-back'));
    expect(data.page).toEqual({ kind: 'list' });
  });

  test('Refresh reads the issue again', async () => {
    const { $ } = draw();
    fireEvent.click($('#iss-refresh'));
    await flush();
    expect(world.api.getIssue).toHaveBeenCalledWith('p1', PATH, { number: 7 });
  });

  test('Refresh is off while the issue is read', () => {
    expect((draw({}, { loading: true }).$('#iss-refresh') as HTMLButtonElement).disabled).toBe(true);
  });

  test('the line over the page shows a notice, and Dismiss clears it', () => {
    const { container, data, ctl } = draw();
    act(() => { ctl.notice(PATH, { kind: 'ok', text: 'Issue updated' }); });
    expect(container.querySelector('.wt-notice')?.textContent).toContain('Issue updated');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(data.notice).toBeNull();
    expect(container.querySelector('.wt-notice')).toBeNull();
  });
});
