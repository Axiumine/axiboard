// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's timeline: each event as a sentence with its icon, and the comments between them in order.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { ctxOf, domHtml, event, makeCtl, message, setUpWorld, tearDownWorld } from '../../../../testing/issues-kit';
import type { World } from '../../../../testing/issues-kit';
import { PICONS } from '../../ui/icons';
import type { TimelineEvent } from './model';
import { Event, EventText, Timeline } from './Timeline';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(tearDownWorld);

const say = (item: TimelineEvent): string => {
  const { container } = render(<EventText event={item} />);
  return container.textContent;
};

describe('the sentence of each event', () => {
  test.each([
    [event('labeled', { label: { name: 'bug', color: 'd73a4a' } }), 'ann added the bug label'],
    [event('labeled'), 'ann added the  label'],
    [event('unlabeled', { label: { name: 'bug', color: 'd73a4a' } }), 'ann removed the bug label'],
    [event('assigned', { subject: 'ann' }), 'ann self-assigned this'],
    [event('assigned', { subject: 'bob' }), 'ann assigned bob'],
    [event('assigned'), 'ann assigned someone'],
    [event('unassigned', { subject: 'bob' }), 'ann unassigned bob'],
    [event('renamed', { from: 'Old', to: 'New' }), 'ann changed the title Old New'],
    [event('closed', { message: 'completed' }), 'ann closed this as completed'],
    [event('closed', { message: 'not-planned' }), 'ann closed this as not planned'],
    [event('closed', { message: 'duplicate' }), 'ann closed this as a duplicate'],
    [event('closed'), 'ann closed this'],
    [event('closed', { message: 'something else' }), 'ann closed this'],
    [event('reopened'), 'ann reopened this'],
    [event('milestoned', { subject: 'v2' }), 'ann added this to the v2 milestone'],
    [event('demilestoned', { subject: 'v2' }), 'ann removed this from the v2 milestone'],
    [event('locked', { message: 'too heated' }), 'ann locked this as too heated and limited the conversation to collaborators'],
    [event('locked'), 'ann locked this as resolved and limited the conversation to collaborators'],
    [event('unlocked'), 'ann unlocked this conversation'],
    [event('pinned'), 'ann pinned this issue'],
    [event('unpinned'), 'ann unpinned this issue'],
    [event('referenced', { from: 'pull request', subject: '#12 Fix', to: 'in acme/other', willClose: true }), 'ann mentioned this in pull request #12 Fix in acme/other (it will close this issue)'],
    [event('referenced', { from: 'commit', subject: 'abc123' }), 'ann mentioned this in commit abc123'],
    [event('something-new'), 'ann'],
  ])('%j reads "%s"', (item, words) => {
    expect(say(item)).toBe(words);
  });

  test('the title before the change is struck out', () => {
    const { container } = render(<EventText event={event('renamed', { from: 'Old', to: 'New' })} />);
    expect(container.querySelector('del')?.textContent).toBe('Old');
  });

  test('the label is drawn in its colours', () => {
    const { container } = render(<EventText event={event('labeled', { label: { name: 'bug', color: 'd73a4a' } })} />);
    expect(container.querySelector('.pr-label')?.textContent).toBe('bug');
  });

  test('the link of a mention opens what it names in the browser, when there is an address', () => {
    render(<EventText event={event('referenced', { from: 'commit', subject: 'abc123', message: 'https://github.com/a/b/commit/abc123' })} />);
    fireEvent.click(screen.getByRole('button', { name: 'abc123' }));
    expect(world.api.openExternal).toHaveBeenCalledWith('https://github.com/a/b/commit/abc123');
  });

  test('a mention without an address opens nothing', () => {
    render(<EventText event={event('referenced', { from: 'commit', subject: 'abc123' })} />);
    fireEvent.click(screen.getByRole('button', { name: 'abc123' }));
    expect(world.api.openExternal).not.toHaveBeenCalled();
  });
});

describe('the row of an event', () => {
  test.each([
    ['closed', 'check'],
    ['reopened', 'refresh'],
    ['renamed', 'pencil'],
    ['labeled', 'tag'],
    ['unlabeled', 'tag'],
    ['assigned', 'file'],
    ['unassigned', 'file'],
    ['milestoned', 'list'],
    ['demilestoned', 'list'],
    ['locked', 'gear'],
    ['unlocked', 'gear'],
    ['pinned', 'note'],
    ['unpinned', 'note'],
    ['referenced', 'link'],
  ] as const)('%s has the %s icon', (type, icon) => {
    const { container } = render(<Event event={event(type)} />);
    expect(container.querySelector('.pr-event')?.className).toBe(`pr-event pr-event--${type}`);
    expect(container.querySelector('.pr-event-icon')?.innerHTML).toContain(domHtml(PICONS[icon](12)));
  });

  test('an event of a type not known has no icon, and its time is shown', () => {
    const { container } = render(<Event event={event('something-new')} />);
    expect(container.querySelector('.pr-event-icon')?.innerHTML).toBe('');
    expect(container.querySelector('.pr-when')?.getAttribute('title')).toBe('2026-01-02T00:00:00Z');
  });
});

describe('the timeline', () => {
  test('puts comments and events in the order they come', () => {
    const { ctl } = makeCtl();
    const ctx = ctxOf(ctl, { detail: { items: [message('C1', { body: 'first' }), event('closed'), message('C2', { body: 'second' }), event('reopened')] } });
    const { container } = render(<Timeline ctx={ctx} />);
    const parts = [...container.querySelectorAll('.pr-timeline > *')].map((node) => node.getAttribute('data-msg') ?? node.className);
    expect(parts).toEqual(['C1', 'pr-event pr-event--closed', 'C2', 'pr-event pr-event--reopened']);
  });

  test('is empty without items', () => {
    const { ctl } = makeCtl();
    const { container } = render(<Timeline ctx={ctxOf(ctl)} />);
    expect(container.querySelector('.pr-timeline')?.children).toHaveLength(0);
  });
});
