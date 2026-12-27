// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's timeline: the notes, and what happened between them, each event as a sentence.
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { ctxOf, event, makeCtl, message, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-issues-kit';
import { Event, EventText, Timeline } from './Timeline';

beforeEach(() => {
  setUpWorld();
});
afterEach(tearDownWorld);

const say = (type: string, extra = {}): string => render(<EventText event={event(type, extra)} />).container.textContent;

describe('each event is a sentence', () => {
  test.each([
    ['labeled', { labels: [{ name: 'bug', color: 'f00' }] }, 'ann added bug label'],
    [
      'labeled',
      {
        labels: [
          { name: 'a', color: '' },
          { name: 'b', color: '' },
        ],
      },
      'ann added ab labels',
    ],
    ['unlabeled', { labels: [{ name: 'bug', color: 'f00' }] }, 'ann removed bug label'],
    ['assigned', { subject: 'bob' }, 'ann assigned bob'],
    ['assigned', { subject: 'ann' }, 'ann self-assigned this'],
    ['unassigned', { subject: 'bob' }, 'ann unassigned bob'],
    ['renamed', { from: 'Old', to: 'New' }, 'ann changed the title Old New'],
    ['closed', {}, 'ann closed this'],
    ['closed', { message: 'merge request !12' }, 'ann closed this via merge request !12'],
    ['reopened', {}, 'ann reopened this'],
    ['milestoned', { subject: 'v1' }, 'ann changed the milestone to v1'],
    ['demilestoned', {}, 'ann removed the milestone'],
    ['locked', {}, 'ann locked the discussion'],
    ['unlocked', {}, 'ann unlocked the discussion'],
    ['confidential', {}, 'ann made this issue confidential'],
    ['public', {}, 'ann made this issue visible to everyone'],
    ['described', {}, 'ann changed the description'],
    ['due', { subject: 'January 1' }, 'ann changed the due date to January 1'],
    ['undue', {}, 'ann removed the due date'],
    ['referenced', { subject: 'merge request !5' }, 'ann mentioned this in merge request !5'],
    ['system', { message: 'created branch fix-8' }, 'ann created branch fix-8'],
  ])('%s %j', (type, extra, expected) => {
    expect(say(type, extra)).toBe(expected);
  });

  test('a label event without labels says "label" of none', () => {
    expect(say('labeled')).toBe('ann added  labels');
  });
});

test('an event has its icon, its sentence and its time; one with no icon has none', () => {
  const known = render(<Event event={event('closed')} />);
  expect(known.container.querySelector('.pr-event--closed .pr-event-icon svg, .pr-event--closed .pr-event-icon .iss-icon')).not.toBeNull();
  const unknown = render(<Event event={event('system', { message: 'x' })} />);
  expect(unknown.container.querySelector('.pr-event-icon')?.children).toHaveLength(0);
});

test('the timeline draws the notes and the events in order', () => {
  const ctl = makeCtl();
  const ctx = ctxOf(ctl, { detail: { items: [message('1'), event('closed'), message('2')] } });
  const { container } = render(<Timeline ctx={ctx} />);
  expect([...(container.querySelector('.pr-timeline')?.children ?? [])].map((child) => child.className.split(' ')[0])).toEqual(['pr-msg', 'pr-event', 'pr-msg']);
});
