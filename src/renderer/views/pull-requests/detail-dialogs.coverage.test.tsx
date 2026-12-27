// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialogs of an open pull request (detail-dialogs.tsx), the cases detail-dialogs.test.tsx does not draw: Review changes with and
// without a form and on one's own pull request, a dialog closed twice, a branch list that is stale, empty, or longer than shown.
import '../../../../testing/pull-requests-page-setup';
import { act, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { FormDialog } from '../../ui/FormDialog';
import { PrChangeBaseBody, PrReviewBody, openPrOverlay } from './detail-dialogs';
import type { BranchesResult, ReviewForm } from './detail-dialogs';
import { queryOf } from '../../../../testing/test-dom';

const PR = { title: 'Add widgets', number: 7, head: 'feature', base: 'main' };
const choices = (result: BranchesResult, pr: { head?: string; base?: string }) => (result.branches ?? []).filter((name) => name !== pr.head && name !== pr.base);
const settle = () =>
  act(async () => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  });

afterEach(() => {
  document.body.replaceChildren();
});

describe('Review changes', () => {
  const open = (props: { mine?: boolean; form?: ReviewForm }) =>
    openPrOverlay((close) => (
      <FormDialog title="Review changes" className="pr-dialog" primaryLabel="Submit" focusSelector="#pr-review-body" onCancel={close}>
        <PrReviewBody {...props} />
      </FormDialog>
    ));

  test("on another one's pull request the three ways are open, and the form takes what is typed and chosen", () => {
    const form: ReviewForm = { body: '', event: 'COMMENT' };
    const handle = open({ form });
    const radios = [...document.querySelectorAll<HTMLInputElement>('input[name="pr-review-event"]')];
    expect(radios.map((r) => [r.value, r.disabled, r.checked])).toEqual([
      ['COMMENT', false, true],
      ['APPROVE', false, false],
      ['REQUEST_CHANGES', false, false],
    ]);
    expect(document.querySelector('.gg-field-hint')).toBeNull();
    act(() => {
      fireEvent.change(queryOf(document, '#pr-review-body', HTMLTextAreaElement), { target: { value: 'Looks good' } });
    });
    act(() => {
      fireEvent.click(radios.at(1) ?? document.body);
    });
    expect(form).toEqual({ body: 'Looks good', event: 'APPROVE' });
    handle.close();
  });

  test("on one's own pull request only Comment is open, and it says why", () => {
    const handle = open({ mine: true });
    const radios = [...document.querySelectorAll<HTMLInputElement>('input[name="pr-review-event"]')];
    expect(radios.map((r) => r.disabled)).toEqual([false, true, true]);
    expect(document.querySelectorAll('.pr-review-event.is-off')).toHaveLength(2);
    expect(document.querySelector('.gg-field-hint')?.textContent).toContain('own pull request');
    handle.close();
  });

  test('without a form nothing is kept', () => {
    const handle = open({});
    act(() => {
      fireEvent.change(queryOf(document, '#pr-review-body', HTMLTextAreaElement), { target: { value: 'x' } });
    });
    act(() => {
      fireEvent.click(document.querySelectorAll('input[name="pr-review-event"]').item(2));
    });
    expect(queryOf(document, '#pr-review-body', HTMLTextAreaElement).value).toBe('x');
    handle.close();
  });
});

describe('a dialog taken out twice', () => {
  test('the second close does nothing', () => {
    const handle = openPrOverlay((close) => (
      <FormDialog title="Delete" primaryLabel="Delete" onCancel={close}>
        <p>sure?</p>
      </FormDialog>
    ));
    expect(document.querySelector('.gg-dialog-overlay')).not.toBeNull();
    handle.close();
    handle.close();
    expect(document.querySelector('.gg-dialog-overlay')).toBeNull();
  });
});

describe('Change base, the cases of its list', () => {
  const open = (read: (query: string | null) => Promise<BranchesResult>) =>
    openPrOverlay((close) => (
      <FormDialog title="Change base branch" className="pr-dialog" primaryLabel="Change base" focusSelector="#pr-base-search" onCancel={close}>
        <PrChangeBaseBody pr={PR} choices={choices} read={read} onChoose={() => undefined} />
      </FormDialog>
    ));

  test('an answer that fails without a message has a general one', async () => {
    const handle = open(() => Promise.resolve({ ok: false }));
    await settle();
    expect(document.querySelector('.pr-base-list .is-error')?.textContent).toBe('The branches could not be read.');
    handle.close();
  });

  test('more branches than are shown say to type, and the default branch is flagged', async () => {
    const handle = open(() => Promise.resolve({ ok: true, branches: ['develop', 'release', 'staging', 'qa', 'main'], defaultBranch: 'develop', totalCount: 40 }));
    await settle();
    expect(document.querySelector('.pr-base-list')?.textContent).toContain('Type to find the others.');
    expect(document.querySelector('.pr-base-option[data-branch="develop"] .pr-flag')?.textContent).toBe('default');
    expect(document.querySelector('.pr-base-option[data-branch="release"] .pr-flag')).toBeNull();
    handle.close();
  });

  test('the whole list, with no count, does not say to type', async () => {
    const handle = open(() => Promise.resolve({ ok: true, branches: ['develop'] }));
    await settle();
    expect(document.querySelector('.pr-base-list')?.textContent).not.toContain('Type to find');
    handle.close();
  });

  test('an answer that comes after a newer question, or after the dialog closed, is dropped', async () => {
    const pending: Array<(value: BranchesResult) => void> = [];
    const handle = open(
      () =>
        new Promise<BranchesResult>((resolve) => {
          pending.push(resolve);
        }),
    );
    const input = queryOf(document, '#pr-base-search', HTMLInputElement);
    await act(async () => {
      fireEvent.input(input, { target: { value: 'rel' } });
      await new Promise<void>((done) => {
        setTimeout(done, 300);
      });
    });
    expect(pending).toHaveLength(2);
    await act(async () => {
      pending[1]?.({ ok: true, branches: ['release'] });
      await Promise.resolve();
    });
    expect(document.querySelector('.pr-base-option')?.getAttribute('data-branch')).toBe('release');
    await act(async () => {
      pending[0]?.({ ok: true, branches: ['stale'] });
      await Promise.resolve();
    });
    expect(document.querySelector('.pr-base-option')?.getAttribute('data-branch')).toBe('release');
    await act(async () => {
      fireEvent.input(input, { target: { value: '   ' } });
      await new Promise<void>((done) => {
        setTimeout(done, 300);
      });
    });
    expect(pending).toHaveLength(3);
    handle.close();
    await act(async () => {
      pending[2]?.({ ok: true, branches: ['late'] });
      await Promise.resolve();
    });
    expect(document.querySelector('.pr-base-option')).toBeNull();
  });
});
