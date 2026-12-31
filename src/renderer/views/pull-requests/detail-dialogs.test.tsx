// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialogs and the sidebar popover of an open pull request (detail-dialogs.tsx,
// side-picker.tsx): drawn by roots of their own at the end of the body, before
// the call returns, and taken out again on close. The flows through the view
// (Review changes) are in detail-flows.golden.test.tsx.
import '../../../../testing/pull-requests-page-setup';
import { act } from 'react';
import { afterEach, describe, expect, test } from 'vitest';
import { FormDialog } from '../../ui/FormDialog';
import { PrChangeBaseBody, PrDeleteBody, openPrOverlay } from './detail-dialogs';
import type { BranchesResult } from './detail-dialogs';
import { closeOpenSidePicker, openPrSidePicker } from './side-picker';
import type { PickItem } from './side-picker';
import { first, instance, must } from '../../../../testing/must';
import { queryOf } from '../../../../testing/test-dom';
import { unchecked } from '../../../../testing/stand-in';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const settle = () =>
  act(async () => {
    await wait(0);
  });

afterEach(() => {
  closeOpenSidePicker();
  document.body.innerHTML = '';
});

describe('Change base', () => {
  const PR = { title: 'Add widgets', number: 7, head: 'feature', base: 'main' };
  const choices = (result: BranchesResult, pr: { head?: string; base?: string }) => (result.branches || []).filter((name) => name !== pr.head && name !== pr.base);

  function open(read: (query: string | null) => Promise<BranchesResult>, chosen: { name: string | null }, onSubmit?: () => unknown) {
    return openPrOverlay((close) => (
      <FormDialog title="Change base branch" className="pr-dialog" primaryLabel="Change base" focusSelector="#pr-base-search" onCancel={close} onSubmit={onSubmit}>
        <PrChangeBaseBody
          pr={PR}
          choices={choices}
          read={read}
          onChoose={(name) => {
            chosen.name = name;
          }}
        />
      </FormDialog>
    ));
  }

  test('the dialog is in the body when the call returns, asks for the branches once, and lists them', async () => {
    const asked: (string | null)[] = [];
    const chosen = { name: unchecked<string | null>(null) };
    const handle = open((query) => {
      asked.push(query);
      return Promise.resolve({ ok: true, branches: ['develop', 'feature', 'main', 'release'], defaultBranch: 'release' });
    }, chosen);
    expect(document.querySelector('.gg-dialog-overlay .gg-dialog.pr-dialog h3')?.textContent).toBe('Change base branch');
    expect(document.querySelector('.pr-dialog-branches')?.textContent).toBe('feature → main');
    expect(document.activeElement?.id).toBe('pr-base-search');
    expect(document.querySelector('#pr-base-list')?.textContent).toContain('Reading branches…');
    await settle();
    expect(asked).toEqual([null]);
    expect([...document.querySelectorAll('.pr-base-option')].map((b) => b.getAttribute('data-branch'))).toEqual(['develop', 'release']);
    first(document, '.pr-base-option[data-branch="develop"]').click();
    await settle();
    expect(chosen.name).toBe('develop');
    expect(document.querySelector('.pr-base-option.on')?.getAttribute('data-branch')).toBe('develop');
    expect(document.querySelector('.pr-base-option.on')?.getAttribute('aria-selected')).toBe('true');
    handle.close();
    expect(document.querySelector('.gg-dialog-overlay')).toBeNull();
  });

  test('typing in the filter asks again 250 ms after the last key, with what was typed', async () => {
    const asked: (string | null)[] = [];
    const handle = open(
      (query) => {
        asked.push(query);
        return Promise.resolve({ ok: true, branches: [] });
      },
      { name: null },
    );
    await settle();
    const input = queryOf(document, '#pr-base-search', HTMLInputElement);
    await act(async () => {
      input.value = ' rel ';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(100);
      input.value = ' release ';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(320);
    });
    expect(asked).toEqual([null, 'release']);
    expect(document.querySelector('#pr-base-list')?.textContent).toBe('No other branch matches.');
    handle.close();
  });

  test('an answer that could not be read says so; Cancel takes the dialog out', async () => {
    open(() => Promise.resolve({ ok: false, error: 'HTTP 502' }), { name: null });
    await settle();
    expect(document.querySelector('#pr-base-list .is-error')?.textContent).toBe('HTTP 502');
    await act(async () => {
      first(document, '.gg-dialog-cancel').click();
      await Promise.resolve();
    });
    expect(document.querySelector('.gg-dialog-overlay')).toBeNull();
  });
});

describe('Delete comment', () => {
  test('says whose comment goes, and the primary button is the danger one', () => {
    const handle = openPrOverlay((close) => (
      <FormDialog title="Delete comment" primaryLabel="Delete" primaryDanger focusSelector=".gg-dialog-cancel" onCancel={close}>
        <PrDeleteBody author="dev-two" />
      </FormDialog>
    ));
    expect(document.querySelector('.gg-dialog-hint')?.innerHTML).toBe('The comment by <b>dev-two</b> is deleted on GitHub. It cannot be brought back.');
    expect(document.querySelector('.gg-dialog-primary')?.classList.contains('gg-dialog-primary-danger')).toBe(true);
    expect(document.activeElement?.classList.contains('gg-dialog-cancel')).toBe(true);
    handle.close();
  });
});

describe('the sidebar popover', () => {
  const PEOPLE: PickItem[] = [
    { login: 'dev-two', name: 'Dev Two', avatar: null },
    { login: 'dev-three', avatar: null },
  ];

  function open(overrides: Record<string, unknown> = {}) {
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    const asked: string[] = [];
    const closed: string[][] = [];
    openPrSidePicker({
      side: 'reviewers',
      anchor,
      current: new Map([['dev-two', must(PEOPLE[0], 'the first candidate')]]),
      author: 'dev-one',
      read: (query) => {
        asked.push(query);
        return Promise.resolve({ ok: true, items: [...PEOPLE, { login: 'dev-one' }] });
      },
      onClose: (chosen) => {
        closed.push([...chosen]);
      },
      ...overrides,
    });
    return { anchor, asked, closed };
  }

  test("a menu at the end of the body, a filter with the focus, the candidates without the pull request's author", async () => {
    const { asked } = open();
    const menu = instance(document.body.lastElementChild, HTMLElement);
    expect(menu.className).toBe('ctx-menu pr-side-menu');
    expect(menu.style.position).toBe('fixed');
    expect(document.activeElement?.classList.contains('pr-side-search')).toBe(true);
    expect(menu.querySelector('.pr-side-options')?.textContent).toContain('Reading…');
    await settle();
    expect(asked).toEqual(['']);
    expect([...menu.querySelectorAll('input[data-key]')].map((i) => i.getAttribute('data-key'))).toEqual(['dev-two', 'dev-three']);
    expect(queryOf(menu, 'input[data-key="dev-two"]', HTMLInputElement).checked).toBe(true);
    expect(queryOf(menu, 'input[data-key="dev-three"]', HTMLInputElement).checked).toBe(false);
  });

  test('closing it (Escape) hands over what is chosen, and the menu goes', async () => {
    const { closed } = open();
    await settle();
    await act(async () => {
      queryOf(document, 'input[data-key="dev-three"]', HTMLInputElement).click();
      queryOf(document, 'input[data-key="dev-two"]', HTMLInputElement).click();
      await Promise.resolve();
    });
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await Promise.resolve();
    });
    expect(closed).toEqual([['dev-three']]);
    expect(document.querySelector('.pr-side-menu')).toBeNull();
  });

  test('a press outside closes it, a press on its own gear or inside does not', async () => {
    const { anchor, closed } = open();
    await settle();
    anchor.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    first(document, '.pr-side-search').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(document.querySelector('.pr-side-menu')).not.toBeNull();
    await act(async () => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await Promise.resolve();
    });
    expect(document.querySelector('.pr-side-menu')).toBeNull();
    expect(closed).toEqual([['dev-two']]);
  });

  test('what is chosen stays listed when the search does not find it; an error is shown; closeOpenSidePicker closes it', async () => {
    const { closed } = open({ read: (query: string) => Promise.resolve(query ? { ok: false, error: 'Could not be read.' } : { ok: true, items: [] }) });
    await settle();
    expect([...document.querySelectorAll('input[data-key]')].map((i) => i.getAttribute('data-key'))).toEqual(['dev-two']);
    const input = queryOf(document, '.pr-side-search', HTMLInputElement);
    await act(async () => {
      input.value = 'x';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(320);
    });
    expect(document.querySelector('.pr-side-options .is-error')?.textContent).toBe('Could not be read.');
    expect(closeOpenSidePicker()).toBe(true);
    expect(closeOpenSidePicker()).toBe(false);
    expect(closed).toEqual([['dev-two']]);
  });
});
