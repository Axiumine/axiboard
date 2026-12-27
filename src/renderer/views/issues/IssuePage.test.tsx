// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's page: reading it, a failure, the header and its editable title, the timeline with its pages, and the line over it.
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { ctxOf, event, flush, head, makeCtl, message, renderLive, setUpWorld, tearDownWorld, timeline, PATH } from '../../../../testing/issues-kit';
import type { HeadExtra, World } from '../../../../testing/issues-kit';
import type { IssueDetail } from './model';
import { IssuePage } from './IssuePage';
import { instance, must } from '../../../../testing/must';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(tearDownWorld);

function draw(headExtra: HeadExtra | null = {}, detail: Partial<IssueDetail> = {}) {
  const rig = makeCtl({ page: { kind: 'issue', number: 7 } });
  if (headExtra) ctxOf(rig.ctl, { head: headExtra, detail });
  else Object.assign(rig.ctl.detailOf(PATH, 7), detail);
  const view = renderLive(rig.ctl, () => <IssuePage ctl={rig.ctl} repo={rig.repo} data={rig.data} number={7} />);
  const pick = (selector: string): HTMLElement => must(view.container.querySelector<HTMLElement>(selector));
  return { ...view, ...rig, pick, detail: rig.ctl.detailOf(PATH, 7) };
}

describe('reading and failing', () => {
  test('says the issue is being read, with Back and Refresh in place', () => {
    const { container, pick } = draw(null);
    expect(container.textContent).toContain('Reading the issue…');
    expect(pick('#iss-back').textContent).toBe('Issues');
    expect(pick('#iss-refresh')).not.toBeNull();
    expect(container.querySelector('.iss-header')).toBeNull();
  });

  test('a failure says why, and Try again reads the issue again', async () => {
    const { container, pick } = draw(null, { error: 'Not found' });
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('Could not read the issue');
    expect(container.textContent).toContain('Not found');
    fireEvent.click(pick('#iss-retry'));
    await flush();
    expect(world.api.getIssue).toHaveBeenCalledWith('p1', PATH, { number: 7 });
    expect(container.querySelector('.iss-header')).not.toBeNull();
    expect(container.querySelector('#iss-retry')).toBeNull();
  });
});

describe('the header', () => {
  test('has the title with its number, the state, who opened it and the comment count', () => {
    const { pick } = draw({ commentCount: 1 });
    expect(pick('.iss-title').textContent).toContain('Fix the cart');
    expect(pick('.iss-title .pr-number').textContent).toBe(' #7');
    expect(pick('.iss-state').textContent).toBe('Open');
    expect(pick('.iss-header-line').textContent).toContain('ann opened this issue');
    expect(pick('.iss-header-line').textContent).toContain('1 comment');
    expect(pick('.iss-header-line').textContent).not.toContain('1 comments');
  });

  test('says how many comments there are', () => {
    expect(draw({ commentCount: 4 }).pick('.iss-header-line').textContent).toContain('4 comments');
  });

  test('a closed issue says so, and has the tools of its address and Start', () => {
    const { pick } = draw({ state: 'CLOSED', stateReason: 'NOT_PLANNED' });
    expect(pick('.iss-state').textContent).toBe('Closed as not planned');
    expect(pick('.iss-header-tools [data-act="browser"]')).not.toBeNull();
    expect(pick('.iss-header-tools .ws-item-start')).not.toBeNull();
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
    const { pick, container, detail } = draw();
    fireEvent.click(pick('.iss-title button'));
    expect(detail.editing).toBe('title');
    const input = must(container.querySelector<HTMLInputElement>('input[name="title"]'));
    expect(input.value).toBe('Fix the cart');
    expect(input.maxLength).toBe(256);
    input.value = 'Fix the basket';
    fireEvent.submit(must(container.querySelector<HTMLElement>('form.iss-title-edit')));
    await flush();
    expect(world.api.editIssue).toHaveBeenCalledWith('p1', PATH, { kind: 'title', issueId: 'I1', title: 'Fix the basket' });
    expect(detail.editing).toBeNull();
    expect(container.querySelector('form')).toBeNull();
  });

  test('Cancel and Escape end the edit; another key does not', () => {
    const { pick, container, detail } = draw();
    fireEvent.click(pick('.iss-title button'));
    const input = must(container.querySelector<HTMLInputElement>('input[name="title"]'));
    fireEvent.keyDown(input, { key: 'a' });
    expect(detail.editing).toBe('title');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(detail.editing).toBeNull();
    fireEvent.click(pick('.iss-title button'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(detail.editing).toBeNull();
    expect(container.querySelector('form')).toBeNull();
  });
});

describe("the timeline's pages", () => {
  test('has no Load more when it is all there', () => {
    expect(draw().container.querySelector('#iss-timeline-more')).toBeNull();
  });

  test('Load more reads the next page after the cursor and adds it', async () => {
    const { pick, container } = draw({}, { hasNextPage: true, endCursor: 'c1', items: [message('C1')] });
    world.api.getIssue.mockResolvedValue({ ok: true, issue: head(), timeline: timeline([message('C2')], { hasNextPage: false }) });
    expect(pick('#iss-timeline-more').textContent).toBe('Load more');
    fireEvent.click(pick('#iss-timeline-more'));
    await flush();
    expect(world.api.getIssue).toHaveBeenCalledWith('p1', PATH, { number: 7, after: 'c1' });
    expect([...container.querySelectorAll('.pr-timeline .pr-msg')].map((node) => node.getAttribute('data-msg'))).toEqual(['C1', 'C2']);
    expect(container.querySelector('#iss-timeline-more')).toBeNull();
  });

  test('says it is loading, and is off, while the next page is read', () => {
    const { pick } = draw({}, { hasNextPage: true, loadingMore: true });
    expect(pick('#iss-timeline-more').textContent).toBe('Loading…');
    expect(instance(pick('#iss-timeline-more'), HTMLButtonElement).disabled).toBe(true);
  });

  test('a page that could not be read says so under the timeline', () => {
    expect(draw({}, { error: 'HTTP 502' }).pick('.pr-conv-main .is-error').textContent).toBe('HTTP 502');
  });
});

describe('the buttons over the page', () => {
  test('Issues goes back to the list', () => {
    const { pick, data } = draw();
    fireEvent.click(pick('#iss-back'));
    expect(data.page).toEqual({ kind: 'list' });
  });

  test('Refresh reads the issue again', async () => {
    const { pick } = draw();
    fireEvent.click(pick('#iss-refresh'));
    await flush();
    expect(world.api.getIssue).toHaveBeenCalledWith('p1', PATH, { number: 7 });
  });

  test('Refresh is off while the issue is read', () => {
    expect(instance(draw({}, { loading: true }).pick('#iss-refresh'), HTMLButtonElement).disabled).toBe(true);
  });

  test('the line over the page shows a notice, and Dismiss clears it', () => {
    const { container, data, ctl } = draw();
    act(() => {
      ctl.notice(PATH, { kind: 'ok', text: 'Issue updated' });
    });
    expect(container.querySelector('.wt-notice')?.textContent).toContain('Issue updated');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(data.notice).toBeNull();
    expect(container.querySelector('.wt-notice')).toBeNull();
  });
});
