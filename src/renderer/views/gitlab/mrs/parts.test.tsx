// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces the view draws everywhere: the state of a merge request, its chips, and the tools of its address.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { row, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import { Chips, PipelineChip, StateBadge, StateIcon, Tools, pipelineWords, stateMark } from './parts';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(tearDownWorld);

describe('the state', () => {
  test.each([
    [{ state: 'opened', draft: false }, 'open', 'Open'],
    [{ state: 'opened', draft: true }, 'draft', 'Draft'],
    [{ state: 'merged', draft: false }, 'merged', 'Merged'],
    [{ state: 'closed', draft: true }, 'closed', 'Closed'],
  ])('%j is %s', (mr, tone, words) => {
    expect(stateMark(mr)).toEqual({ tone, words });
  });

  test('the icon is the merge one, and a cross for a closed merge request', () => {
    const { container, rerender } = render(<StateIcon tone="open" />);
    expect(container.querySelector('.pr-state--open')).not.toBeNull();
    const merge = container.innerHTML;
    rerender(<StateIcon tone="closed" />);
    expect(container.querySelector('.pr-state--closed')).not.toBeNull();
    expect(container.innerHTML).not.toBe(merge);
  });

  test('the badge of the header says it, a closed one in the grey of the style', () => {
    const { container, rerender } = render(<StateBadge mr={{ state: 'merged', draft: false }} />);
    expect(container.querySelector('.iss-state--merged')?.textContent).toBe('Merged');
    rerender(<StateBadge mr={{ state: 'closed', draft: false }} />);
    expect(container.querySelector('.iss-state--draft')?.textContent).toBe('Closed');
  });
});

describe('pipelines', () => {
  test.each([
    ['success', 'ok', 'passed'],
    ['failed', 'fail', 'failed'],
    ['running', 'wait', 'running'],
    ['waiting_for_resource', 'wait', 'pending'],
    ['canceled', 'none', 'canceled'],
    ['manual', 'wait', 'waiting for a manual job'],
    ['strange_new_state', 'none', 'strange new state'],
  ])('%s is %s, "%s"', (status, kind, words) => {
    expect(pipelineWords(status)).toEqual({ kind, words });
  });

  test('the chip is coloured by its kind', () => {
    const { container, rerender } = render(<PipelineChip pipeline={{ id: 1, status: 'success', url: null }} />);
    expect(container.querySelector('.pr-badge--checks-ok')?.textContent).toBe('Pipeline passed');
    rerender(<PipelineChip pipeline={{ id: 1, status: 'failed', url: null }} />);
    expect(container.querySelector('.pr-badge--checks-fail')).not.toBeNull();
    rerender(<PipelineChip pipeline={{ id: 1, status: 'skipped', url: null }} />);
    expect(container.querySelector('.pr-badge')?.className).toBe('pr-badge');
  });
});

describe('the chips of a row', () => {
  const chips = (extra: Parameters<typeof row>[1]): string[] => {
    const { container } = render(<Chips mr={row(1, extra)} />);
    return [...container.querySelectorAll('.pr-badge')].map((badge) => badge.textContent);
  };

  test('an open, ready merge request with nothing known has only what blocks or allows its merge', () => {
    expect(chips({})).toEqual(['Ready to merge']);
  });

  test('a draft, its pipeline, its approval and what blocks it', () => {
    expect(
      chips({
        draft: true,
        pipeline: { id: 1, status: 'running', url: null },
        approval: { approved: true, left: 0 },
        mergeability: { code: 'draft_status', text: 'It is a draft', tone: 'blocked' },
      }),
    ).toEqual(['Draft', 'Pipeline running', 'Approved']);
    expect(chips({ mergeability: { code: 'conflict', text: 'It has conflicts', tone: 'blocked' } })).toEqual(['It has conflicts']);
    expect(chips({ mergeability: { code: 'checking', text: 'Checking', tone: 'wait' } })).toEqual(['Checking']);
  });

  test('approvals still needed are counted, none is nothing', () => {
    expect(chips({ approval: { approved: false, left: 1 } })).toContain('1 approval left');
    expect(chips({ approval: { approved: false, left: 2 } })).toContain('2 approvals left');
    expect(chips({ approval: { approved: false, left: 0 } })).toEqual(['Ready to merge']);
  });

  test('a merged or closed one has no draft or merge chip', () => {
    expect(chips({ state: 'merged', draft: true, pipeline: { id: 1, status: 'success', url: null } })).toEqual(['Pipeline passed']);
    expect(chips({ state: 'closed', mergeability: { code: 'not_open', text: 'It is not open', tone: 'none' } })).toEqual([]);
  });
});

describe('the tools of the address and Start', () => {
  const draw = () => {
    const mr = row(12, { title: 'Fix the cart' });
    const view = render(<Tools project={{ id: 'p1' }} itemText="acme/widgets!12" prompt="Work on it" mr={mr} />);
    return { ...view, mr };
  };

  test('copy, open here, open in a window and open in the browser, each for the address', () => {
    const { mr } = draw();
    fireEvent.click(screen.getByTitle('Copy the address'));
    expect(world.api.writeClipboard).toHaveBeenCalledWith(mr.url);
    fireEvent.click(screen.getByTitle('Open here'));
    expect(world.deps.openHere).toHaveBeenCalledWith(mr.url, '!12 Fix the cart');
    fireEvent.click(screen.getByTitle('Open in a window of its own'));
    expect(world.api.openWebWindow).toHaveBeenCalledWith(mr.url, '!12 Fix the cart');
    fireEvent.click(screen.getByTitle('Open in the browser'));
    expect(world.api.openExternal).toHaveBeenCalledWith(mr.url);
  });

  test('Start opens the menu of the todos for the merge request, filed under its name', () => {
    draw();
    const start = screen.getByRole('button', { name: 'Start a session on merge request !12' });
    fireEvent.click(start);
    expect(world.deps.startMenu).toHaveBeenCalledWith({ id: 'p1' }, 'gitlab-mrs', { itemText: 'acme/widgets!12', prompt: 'Work on it' }, start);
  });
});
