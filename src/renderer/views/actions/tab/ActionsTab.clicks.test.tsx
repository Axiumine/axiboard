// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab as a whole on a canned window.api: what a click does by its action, and the filters of the runs
// list.
// Run: npx vitest run src/renderer/views/actions/tab/ActionsTab.clicks.test.tsx
import { callsOf, first, must, reactHandler } from '../../../../../testing/must';
import { partly } from '../../../../../testing/stand-in';
import { queryOf } from '../../../../../testing/test-dom';
import type * as React from 'react';
import { act, fireEvent } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { RUN, kit, controller, settle, q, qa, click, here, open, tabLifecycle } from '../../../../../testing/actions-tab-rig';
import { handleClick } from './ActionsTab';
import { wireProjectPage } from '../../../app/wire/project-page';

wireProjectPage();

tabLifecycle();

describe('handleClick', () => {
  const event = (target: Element) => partly<React.MouseEvent>({ target, stopPropagation: vi.fn() });
  const button = (act: string, extra: Record<string, string> = {}, disabled = false) => {
    const el = document.createElement('button');
    el.dataset.act = act;
    Object.assign(el.dataset, extra);
    el.disabled = disabled;
    document.body.appendChild(el);
    return el;
  };

  test('ignores a click on nothing with an action, on a disabled button, and when there is no repository', async () => {
    await open();
    const hooks = vi.fn();
    controller.hooks = { click: hooks };
    handleClick(controller, event(document.createElement('div')));
    handleClick(controller, event(button('anything', {}, true)));
    handleClick(controller, event(button('anything')));
    expect(hooks).toHaveBeenCalledTimes(1);
    controller.state.repositories = [];
    handleClick(controller, event(button('anything')));
    expect(hooks).toHaveBeenCalledTimes(1);
  });

  test('the actions of the runs list', async () => {
    await open();
    // A run opens from its row, but not from its menu button.
    const row = q('.act-run[data-id="1"]');
    fireEvent.click(first(row, '[data-act="run-menu"]'));
    expect(kit.menus).toHaveLength(1);
    expect(here().data.page.kind).toBe('runs');
    await click('.act-run[data-id="1"]');
    expect(here().data.page).toMatchObject({ kind: 'run', runId: 1 });
    act(() => {
      controller.back();
    });
    // The menu of a run that is not in any list opens nothing.
    handleClick(controller, event(button('run-menu', { id: '404' })));
    expect(kit.menus).toHaveLength(1);
    // A run read for its own page is found there.
    here().data.extra.set('run:77@', { data: { run: { ...RUN, id: 77 } } });
    here().data.extra.set('run:78@', { data: null });
    here().data.extra.set('run:79@', { data: { run: { ...RUN, id: 79 } } });
    here().data.extra.set('manage', {});
    here().data.runs.set('nodata', { data: null, error: null, errorCode: null, loading: false, loadedAt: 0, request: 0 });
    handleClick(controller, event(button('run-menu', { id: '77' })));
    expect(kit.menus).toHaveLength(2);
    handleClick(controller, event(button('run-menu', { id: '79' })));
    expect(kit.menus).toHaveLength(3);
  });

  test('a click that lands inside the menu button of a row does not open the run', async () => {
    await open();
    const row = q('.act-run[data-id="1"]');
    const inner = partly<Element>({ closest: (selector: string) => (selector === '[data-act]' ? row : q('.act-run [data-act="run-menu"]')) });
    const before = here().data.page;
    handleClick(controller, partly<React.MouseEvent>({ target: inner, stopPropagation: vi.fn() }));
    expect(here().data.page).toBe(before);
  });

  test('the filters, the pages of the list, Run workflow, the workflow menu, Enable and the file', async () => {
    await open();
    await click('[data-act="nav-workflow"][data-id="11"]');
    here().data.query = 'cart';
    await act(async () => {
      await controller.loadRuns();
    });
    await click('[data-act="clear-filter"]');
    expect(here().data.query).toBe('');
    await click('[data-act="page-next"]');
    expect(here().data.pageNo).toBe(2);
    expect(here().data.page).toMatchObject({ kind: 'runs', pageNo: 2 });
    await click('[data-act="page-prev"]');
    await click('[data-act="page-prev"]');
    expect(here().data.pageNo).toBe(1);
    await click('[data-act="filter-menu"][data-key="event"]');
    expect(kit.filterMenus).toHaveLength(1);
    await click('[data-act="dispatch"]');
    expect(document.querySelector('.act-dispatch')).not.toBeNull();
    fireEvent.click(first(document, '.gg-dialog-cancel'));
    await click('[data-act="workflow-menu"]');
    expect(kit.menus.at(-1)?.map((i) => i.label)).toContain('Create status badge');
    await click('[data-act="nav-workflow"][data-id="12"]');
    await click('[data-act="enable"]');
    expect(callsOf(kit.api.editActions).at(-1)?.[2]).toEqual({ kind: 'enable', workflowId: 12 });
  });

  test('a workflow run by GitHub has no file to view, and other pages ignore what belongs to a workflow page', async () => {
    await open();
    await click('[data-act="nav-workflow"][data-id="13"]');
    const view = button('view-workflow-file');
    handleClick(controller, event(view));
    expect(here().data.page.kind).toBe('runs');
    here().data.page = { kind: 'caches' };
    handleClick(controller, event(view));
    handleClick(controller, event(button('enable')));
    handleClick(controller, event(button('dispatch')));
    handleClick(controller, event(button('workflow-menu')));
    expect(callsOf(kit.api.editActions).at(-1)?.[2]).toEqual({ kind: 'enable', workflowId: 0 });
    Reflect.deleteProperty(must(here().data.repo, 'the repository'), 'defaultBranch');
    here().data.page = { kind: 'runs', workflowId: 11 };
    handleClick(controller, event(view));
    expect(here().data.page).toMatchObject({ kind: 'file', ref: 'HEAD' });
    here().data.repo = null;
    here().data.page = { kind: 'runs', workflowId: 11 };
    handleClick(controller, event(view));
    expect(here().data.page).toMatchObject({ kind: 'file', ref: 'HEAD' });
  });

  test('Try again reads again, and Back goes back', async () => {
    await open();
    await click('[data-act="nav-caches"]');
    const before = callsOf(kit.api.getActionsWorkflows).length;
    handleClick(controller, event(button('retry')));
    expect(callsOf(kit.api.getActionsWorkflows).length).toBeGreaterThan(before);
    handleClick(controller, event(button('back')));
    expect(here().data.page.kind).toBe('runs');
  });
});

describe('the filters', () => {
  const input = () => queryOf(document, '#act-query', HTMLInputElement);

  test('the box of the search lets go of its listener when React takes the reference away', async () => {
    await open();
    const ref = reactHandler(input(), 'ref');
    expect(typeof ref).toBe('function');
    expect(ref(null)).toBeUndefined();
  });

  test('Enter applies what is typed, Escape clears it, and leaving the box applies it too', async () => {
    await open();
    const runs = () => callsOf(kit.api.getActionsRuns).length;
    const before = runs();
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(runs()).toBe(before);
    input().value = 'cart';
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(here().data.query).toBe('cart');
    expect(runs()).toBeGreaterThan(before);
    await settle();
    input().value = 'cart';
    fireEvent.keyDown(input(), { key: 'a' });
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(input().value).toBe('');
    expect(here().data.query).toBe('');
    await settle();
    fireEvent.keyDown(input(), { key: 'Escape' });
    input().value = 'cart2';
    fireEvent.blur(input());
    expect(here().data.query).toBe('cart2');
    await settle();
    input().value = 'cart3';
    input().dispatchEvent(new Event('search'));
    expect(here().data.query).toBe('cart3');
  });

  test('a filter that is not applied because there is no repository, and the buttons that show what is set', async () => {
    await open();
    here().data.query = 'event:push branch:dev';
    act(() => {
      controller.paintMain({ force: true });
    });
    const buttons = qa('[data-act="filter-menu"]').map((b) => b.textContent);
    expect(buttons[0]).toBe('Workflow');
    expect(buttons).toContain('Event: push');
    expect(buttons).toContain('Branch: dev');
    expect(qa('[data-act="filter-menu"].is-on')).toHaveLength(2);
    await click('[data-act="nav-workflow"][data-id="11"]');
    expect(qa('[data-act="filter-menu"]').map((b) => b.getAttribute('data-key'))).not.toContain('workflow');
    controller.state.repositories = [];
    input().value = 'x';
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(callsOf(kit.api.getActionsRuns).length).toBeGreaterThan(0);
  });
});
