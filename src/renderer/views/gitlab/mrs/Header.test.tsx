// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The head of a merge request's page: its title (editable), its state and branches, its tools, and its tabs.
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FULL, PATH, commit, ctxOf, flush, makeCtl, pipeline, renderLive, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import { Header } from './Header';
import * as controller from './mr-controller';
import { first, must } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(() => {
  tearDownWorld();
  vi.restoreAllMocks();
});

const source = { project: { id: 'p1' }, repoPath: PATH, host: 'gitlab.com', fullPath: FULL };

function draw(extra: Parameters<typeof ctxOf>[1] = {}) {
  const ctx = ctxOf(makeCtl().ctl, extra);
  const view = renderLive(ctx.ctl, () => <Header ctx={ctx} source={source} />);
  return { ...view, ctx, pick: (selector: string): HTMLElement => unchecked<HTMLElement>(view.container.querySelector(selector)) };
}

describe('what it says', () => {
  test('the title and number, the state, who wants to merge what into what, and the tools', () => {
    const { pick, container } = draw({ head: { title: 'Fix the cart' } });
    expect(pick('.iss-title span').textContent).toBe('Fix the cart');
    expect(pick('.pr-number').textContent).toBe(' !12');
    expect(pick('.iss-state').textContent).toBe('Open');
    expect(pick('.iss-header-line .pr-muted').textContent).toContain('ann wants to merge feat/x into main');
    expect(container.querySelector('.pr-link-tools')).not.toBeNull();
    expect(container.querySelector('.ws-item-start')).not.toBeNull();
  });
});

describe('the title', () => {
  test('Edit shows a box with the title; Save sends what was typed, Cancel and Escape give up', async () => {
    const { pick, container, ctx } = draw();
    fireEvent.click(pick('#mr-title-edit'));
    expect(ctx.detail.editing).toBe('title');
    const input = must(container.querySelector<HTMLInputElement>('input[name="title"]'));
    expect(input.value).toBe('Merge request 12');
    fireEvent.change(input, { target: { value: 'Better title' } });
    fireEvent.submit(must(container.querySelector<HTMLFormElement>('form')));
    await flush();
    expect(world.api.editGitlabMergeRequest).toHaveBeenCalledWith('p1', PATH, expect.objectContaining({ kind: 'title', title: 'Better title' }));
    expect(ctx.detail.editing).toBeNull();
    fireEvent.click(pick('#mr-title-edit'));
    fireEvent.keyDown(first(container, 'input[name="title"]'), { key: 'a' });
    expect(ctx.detail.editing).toBe('title');
    fireEvent.keyDown(first(container, 'input[name="title"]'), { key: 'Escape' });
    expect(ctx.detail.editing).toBeNull();
    fireEvent.click(pick('#mr-title-edit'));
    fireEvent.click(first(container, 'button.ws-btn:not(.ws-btn--primary)'));
    expect(ctx.detail.editing).toBeNull();
  });
});

describe('the tabs', () => {
  test('the four, the one on show marked, with the counts that are known', () => {
    const { container } = draw({ head: { changesCount: 3 }, detail: { tab: 'changes' } });
    const tabs = [...container.querySelectorAll('.pr-tab')];
    expect(tabs.map((tab) => tab.getAttribute('data-tab'))).toEqual(['overview', 'commits', 'changes', 'pipelines']);
    expect(tabs.map((tab) => tab.className.includes(' on'))).toEqual([false, false, true, false]);
    expect(tabs.map((tab) => tab.querySelector('.pr-tab-count')?.textContent ?? '')).toEqual(['', '', '3', '']);
  });

  test('the counts of what was read', () => {
    const { container } = draw({ head: { changesCount: 0 } });
    const read = draw();
    read.ctx.detail.commits.data = [commit('aaaa1111')];
    read.ctx.detail.pipelines.data = [pipeline(1), pipeline(2)];
    act(() => {
      read.ctx.ctl.bump();
    });
    expect(container.querySelectorAll('.pr-tab-count')).toHaveLength(0);
    expect([...read.container.querySelectorAll('.pr-tab-count')].map((count) => count.textContent)).toEqual(['1', '2', '2']);
  });

  test('a click shows the tab', () => {
    const setTab = vi.spyOn(controller, 'setTab').mockImplementation(() => {});
    const { pick, ctx } = draw();
    fireEvent.click(pick('[data-tab="commits"]'));
    expect(setTab).toHaveBeenCalledWith(ctx.ctl, 12, 'commits');
  });
});
