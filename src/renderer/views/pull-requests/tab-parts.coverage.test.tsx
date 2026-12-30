// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces of the Pull Requests tab (tab-parts.tsx): icons from SVG text, the notice, the Remote choice, the bodies of the
// dialogs, the two filter menus and the confirmation dialog's keys.
import '../../../../testing/pull-requests-page-setup';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { IconSvg, PR_ACTION_COPY, PrActionDialog, PrConfirmBody, PrDialogHead, PrFilterMenu, PrMergeBody, PrNotice, PrPeopleMenu, PrPeopleMenuContent, PrRemoteSelect, PrRemotesButton } from './tab-parts';
import { first } from '../../../../testing/must';
import { queryOf } from '../../../../testing/test-dom';
import { partly, unchecked } from '../../../../testing/stand-in';

const ICONS = { x: (size: number) => `<svg width="${size}" data-icon="x"></svg>`, chevronDown: (size: number) => `<svg width="${size}" data-icon="down"></svg>` };
const PR = { number: 7, title: 'Add widgets', head: 'feature', base: 'main', state: 'OPEN' as const, isDraft: false };

describe('an icon given as SVG text', () => {
  test('its tags, attributes and texts come out as elements, and the same text twice is parsed once', () => {
    const svg = '<svg width="10" stroke-width="2" class="c" data-x="1" aria-label="a"><title>hello</title><path d="M0 0"/><g><circle r=""/></g></svg>';
    const { container } = render(<IconSvg svg={svg} />);
    const el = container.querySelector('svg');
    expect(el?.getAttribute('class')).toBe('c');
    expect(el?.getAttribute('stroke-width')).toBe('2');
    expect(el?.getAttribute('data-x')).toBe('1');
    expect(el?.getAttribute('aria-label')).toBe('a');
    expect(el?.querySelector('title')?.textContent).toBe('hello');
    expect(el?.querySelector('g circle')).not.toBeNull();
    expect(render(<IconSvg svg={svg} />).container.innerHTML).toBe(container.innerHTML);
  });

  test('text between tags, a stray closing tag and a bare attribute are read', () => {
    const { container } = render(<IconSvg svg={'plain </x><b data-flag>bold</b>'} />);
    expect(container.textContent).toBe('plain bold');
    expect(container.querySelector('b')?.getAttribute('data-flag')).toBe('');
  });

  test('a "<" that opens no tag, and a tag that never ends, are left out', () => {
    const { container } = render(<IconSvg svg={'a < b <i x'} />);
    expect(container.textContent).toBe('a  b i x');
    expect(container.querySelector('i')).toBeNull();
  });

  test('no text, no icon', () => {
    expect(render(<IconSvg svg="" />).container.innerHTML).toBe('');
  });
});

describe('the notice line', () => {
  test('nothing without a notice', () => {
    expect(render(<PrNotice notice={null} icons={ICONS} />).container.innerHTML).toBe('');
    expect(render(<PrNotice notice={undefined} icons={ICONS} />).container.innerHTML).toBe('');
  });

  test('a busy one has a dot and no button; another kind has a Dismiss button that calls back', () => {
    const busy = render(<PrNotice notice={{ kind: 'busy', text: 'Working' }} icons={ICONS} />).container;
    expect(busy.querySelector('.git-loading-dot')).not.toBeNull();
    expect(busy.querySelector('button')).toBeNull();
    const onClose = vi.fn();
    const error = render(<PrNotice notice={{ kind: 'error', text: 'Failed' }} icons={ICONS} onClose={onClose} />).container;
    expect(error.querySelector('.wt-notice--error .wt-notice-text')?.textContent).toBe('Failed');
    fireEvent.click(first(error, 'button'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('a page whose icons have no x draws the button with no icon', () => {
    const { container } = render(<PrNotice notice={{ kind: 'info', text: 'Hi' }} icons={{}} />);
    expect(container.querySelector('button svg')).toBeNull();
  });
});

describe('the Remote choice', () => {
  test('one remote or none has no choice', () => {
    expect(render(<PrRemoteSelect data={{}} />).container.innerHTML).toBe('');
    expect(render(<PrRemoteSelect data={{ remotes: [{ name: 'origin', slug: 'a/b' }] }} />).container.innerHTML).toBe('');
  });

  test('two remotes make a combo on the one chosen, or the first, and a pick is told', () => {
    const remotes = [
      { name: 'origin', slug: 'a/b' },
      { name: 'upstream', slug: 'c/d' },
    ];
    const onPick = vi.fn();
    const chosen = render(<PrRemoteSelect data={{ remotes, remote: 'upstream' }} onPick={onPick} />).container;
    const select = queryOf(chosen, 'select', HTMLSelectElement);
    expect(select.value).toBe('upstream');
    expect([...select.options].map((o) => o.textContent)).toEqual(['origin · a/b', 'upstream · c/d']);
    fireEvent.change(select, { target: { value: 'origin' } });
    expect(onPick).toHaveBeenCalledWith('origin');
    const first = queryOf(render(<PrRemoteSelect data={{ remotes }} />).container, 'select', HTMLSelectElement);
    expect(first.value).toBe('origin');
    fireEvent.change(first, { target: { value: 'upstream' } });
  });

  test('the button of several repositories shows only when one has two remotes, and gives its element on a click', () => {
    const two = {
      remotes: [
        { name: 'o', slug: 'a/b' },
        { name: 'u', slug: 'c/d' },
      ],
    };
    expect(render(<PrRemotesButton entries={[{ data: {} }, { data: { remotes: [{ name: 'o', slug: 'a/b' }] } }]} icons={ICONS} />).container.innerHTML).toBe('');
    const onClick = vi.fn();
    const { container } = render(<PrRemotesButton entries={[{ data: {} }, { data: two }]} icons={ICONS} onClick={onClick} />);
    const button = first(container, '#pr-remotes');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledWith(button);
    expect(button.querySelector('[data-icon="down"]')).not.toBeNull();
    const noHandler = first(render(<PrRemotesButton entries={[{ data: two }]} icons={{}} />).container, '#pr-remotes');
    fireEvent.click(noHandler);
  });
});

describe('the heads and bodies of the dialogs', () => {
  test('the head shows the state of the pull request, its title, number and branches', () => {
    for (const [pr, status] of [
      [PR, 'open'],
      [{ ...PR, isDraft: true }, 'draft'],
      [{ ...PR, state: 'MERGED' as const }, 'merged'],
      [{ ...PR, state: 'CLOSED' as const }, 'closed'],
    ] as const) {
      const { container } = render(<PrDialogHead pr={pr} />);
      expect(container.querySelector(`.pr-state--${status}`)).not.toBeNull();
      expect(container.querySelector('.pr-dialog-branches')?.textContent).toBe('feature → main');
      expect(container.querySelector('.pr-number')?.textContent).toBe('#7');
    }
  });

  test('each confirmation says what it does', () => {
    for (const action of ['draft', 'ready', 'reopen', 'close'] as const) {
      const { container } = render(<PrConfirmBody pr={PR} action={action} />);
      expect(container.querySelector('.gg-dialog-hint')?.textContent).toBe(PR_ACTION_COPY[action].text);
    }
    expect(PR_ACTION_COPY.close.danger).toBe(true);
  });
});

describe('the merge dialog', () => {
  const repo = { mergeMethods: ['merge', 'squash', 'rebase'], defaultMethod: 'squash', deleteBranchOnMerge: true };
  const body = (pr: object, ...given: [object | null | undefined] | []) => render(<PrMergeBody pr={{ ...PR, ...pr }} repo={unchecked(given.length ? given[0] : repo)} />).container;

  test('the methods by name, the default one chosen, and the branch deleted when the repository says so', () => {
    const c = body({});
    expect([...c.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Create a merge commit', 'Squash and merge', 'Rebase and merge']);
    expect(queryOf(c, 'select', HTMLSelectElement).value).toBe('squash');
    expect(queryOf(c, '#pr-merge-delete', HTMLInputElement).checked).toBe(true);
    expect(c.querySelector('.gg-field-hint')?.textContent).toContain('On GitHub only');
    expect(c.querySelector('.gg-dialog-warning')).toBeNull();
  });

  test('a default the repository does not allow gives the first method; an unknown method shows as it is', () => {
    expect(queryOf(body({}, { mergeMethods: ['rebase'], defaultMethod: 'squash' }), 'select', HTMLSelectElement).value).toBe('rebase');
    expect(body({}, { mergeMethods: ['custom'] }).querySelector('option')?.textContent).toBe('custom');
  });

  test('a repository that is not known has no method and keeps its branch', () => {
    for (const unknown of [null, undefined, {}]) {
      const c = body({}, unknown);
      expect(c.querySelectorAll('option')).toHaveLength(0);
      expect(queryOf(c, '#pr-merge-delete', HTMLInputElement).checked).toBe(false);
    }
  });

  test('a pull request from a fork cannot have its branch deleted', () => {
    const c = body({ crossRepository: true });
    expect(queryOf(c, '#pr-merge-delete', HTMLInputElement).disabled).toBe(true);
    expect(queryOf(c, '#pr-merge-delete', HTMLInputElement).checked).toBe(false);
    expect(c.querySelector('.gg-field-hint')?.textContent).toContain('fork');
  });

  test('each thing that could go wrong is said', () => {
    const texts = (pr: object): string[] => [...body(pr).querySelectorAll('.gg-dialog-warning')].map((p) => p.textContent);
    expect(texts({ checks: 'FAILURE' })).toEqual(['Its checks failed.']);
    expect(texts({ checks: 'ERROR' })).toEqual(['Its checks failed.']);
    expect(texts({ checks: 'PENDING' })).toEqual(['Its checks are still running.']);
    expect(texts({ checks: 'EXPECTED' })).toEqual(['Its checks are still running.']);
    expect(texts({ checks: 'SUCCESS' })).toEqual([]);
    expect(texts({ reviewDecision: 'CHANGES_REQUESTED' })).toEqual(['A reviewer asked for changes.']);
    expect(texts({ reviewDecision: 'REVIEW_REQUIRED' })).toEqual(['It has not been approved yet.']);
    expect(texts({ reviewDecision: 'APPROVED' })).toEqual([]);
    expect(texts({ mergeable: 'UNKNOWN' })).toEqual(['GitHub has not worked out yet whether it can be merged.']);
    expect(texts({ checks: 'FAILURE', reviewDecision: 'CHANGES_REQUESTED', mergeable: 'UNKNOWN' })).toHaveLength(3);
  });

  test('the refs hand the method and the checkbox to the caller', () => {
    const methodRef = { current: unchecked<HTMLSelectElement | null>(null) };
    const deleteRef = { current: unchecked<HTMLInputElement | null>(null) };
    render(<PrMergeBody pr={PR} repo={repo} methodRef={methodRef} deleteRef={deleteRef} />);
    expect(methodRef.current?.id).toBe('pr-merge-method');
    expect(deleteRef.current?.id).toBe('pr-merge-delete');
  });
});

describe('the states filter', () => {
  test('a box for each state; the one chosen alone cannot be taken off; a way back to the default shows when it is not the default', () => {
    const onSet = vi.fn();
    const { container, rerender } = render(<PrFilterMenu state={{ filter: ['open'] }} onSet={onSet} />);
    const boxes = [...container.querySelectorAll<HTMLInputElement>('input[data-key]')];
    expect(boxes.map((b) => b.dataset.key)).toEqual(['open', 'draft', 'closed', 'merged']);
    expect(boxes.map((b) => b.disabled)).toEqual([true, false, false, false]);
    expect(container.querySelector('.is-last')?.getAttribute('title')).toBe('At least one stays chosen');
    expect(container.querySelector('.pr-filter-reset')?.textContent).toBe('Open and draft only');
    fireEvent.click(boxes.at(3) ?? document.body);
    expect(onSet.mock.lastCall?.[0]).toHaveLength(2);
    expect(onSet.mock.lastCall?.[0]).toEqual(expect.arrayContaining(['open', 'merged']));
    fireEvent.click(first(container, '.pr-filter-reset'));
    expect(onSet).toHaveBeenLastCalledWith(['open', 'draft']);
    rerender(<PrFilterMenu state={{ filter: ['open', 'draft'] }} onSet={onSet} />);
    expect(container.querySelector('.pr-filter-reset')).toBeNull();
    expect(container.querySelector('.is-last')).toBeNull();
  });
});

describe('the People filter', () => {
  let count = 0;
  const authored = (author: string, extra: object = {}) => ({ number: ++count, state: 'OPEN' as const, isDraft: false, author, ...extra });

  test('with no one listed it says so, and has no way back', () => {
    const { container } = render(<PrPeopleMenuContent choices={[]} people={[]} onToggle={vi.fn()} onEveryone={vi.fn()} />);
    expect(container.querySelector('.pr-filter-empty')?.textContent).toBe('No pull requests listed yet.');
    expect(container.querySelector('.pr-filter-reset')).toBeNull();
  });

  test("each author with how many, the account's own marked, and Everyone when someone is chosen", () => {
    const onToggle = vi.fn();
    const onEveryone = vi.fn();
    const { container } = render(
      <PrPeopleMenuContent
        choices={[
          { login: 'me', count: 2, avatar: null, you: true },
          { login: 'dev-two', count: 1, avatar: 'https://example.com/a.png', you: false },
        ]}
        people={['dev-two']}
        onToggle={onToggle}
        onEveryone={onEveryone}
      />,
    );
    expect(container.querySelector('.pr-person-you')?.textContent).toBe('you');
    expect([...container.querySelectorAll('.pr-person-count')].map((c) => c.textContent)).toEqual(['2', '1']);
    expect(container.querySelector<HTMLInputElement>('input[data-login="dev-two"]')?.checked).toBe(true);
    fireEvent.click(first(container, 'input[data-login="me"]'));
    expect(onToggle).toHaveBeenCalledWith('me');
    fireEvent.click(first(container, '.pr-filter-reset'));
    expect(onEveryone).toHaveBeenCalledTimes(1);
  });

  test('the open menu lists the authors of what the filter shows, from the open and the paged lists, and a choice is made at once', () => {
    const onSet = vi.fn();
    const datas = [{ open: { items: [authored('me', { viewerDidAuthor: true }), authored('dev-two'), authored('dev-two', { state: 'MERGED' as const })] }, page: { items: [authored('dev-three', { state: 'MERGED' as const })] } }, { open: null, page: null }, {}];
    const { container, rerender } = render(<PrPeopleMenu state={{ filter: ['open', 'draft'], people: [] }} datas={datas} onSet={onSet} />);
    expect([...container.querySelectorAll('.pr-person-name')].map((n) => n.textContent.replace(/\s+/g, ' ').trim())).toEqual(['me you', 'dev-two']);
    fireEvent.click(first(container, 'input[data-login="dev-two"]'));
    expect(onSet).toHaveBeenLastCalledWith(['dev-two']);
    rerender(<PrPeopleMenu state={{ filter: ['open', 'draft', 'merged'], people: ['dev-two'] }} datas={datas} onSet={onSet} />);
    expect(container.querySelectorAll('.pr-person')).toHaveLength(3);
    fireEvent.click(first(container, 'input[data-login="dev-two"]'));
    expect(onSet).toHaveBeenLastCalledWith([]);
    fireEvent.click(first(container, 'input[data-login="me"]'));
    expect(onSet).toHaveBeenLastCalledWith(['dev-two', 'me']);
    fireEvent.click(first(container, '.pr-filter-reset'));
    expect(onSet).toHaveBeenLastCalledWith([]);
  });
});

describe('the People filter of a state that has no people yet', () => {
  test('it lists the authors with none chosen', () => {
    const state = partly<{ filter: string[]; people: string[] }>({ filter: ['open'] });
    const datas = [{ open: { items: [{ number: 1, state: 'OPEN' as const, isDraft: false, author: 'dev-two' }] } }];
    const { container } = render(<PrPeopleMenu state={state} datas={datas} onSet={vi.fn()} />);
    expect(container.querySelector<HTMLInputElement>('input[data-login="dev-two"]')?.checked).toBe(false);
    expect(container.querySelector('.pr-filter-reset')).toBeNull();
  });
});

describe('the confirmation dialog', () => {
  const open = (extra: Partial<{ primaryDanger: boolean; focusSelector: string }> = {}) => {
    const onSubmit = vi.fn(() => Promise.resolve());
    const onCancel = vi.fn();
    render(
      <PrActionDialog title="Close pull request" primaryLabel="Close" onCancel={onCancel} onSubmit={onSubmit} {...extra}>
        <p>sure?</p>
      </PrActionDialog>,
    );
    return { onSubmit, onCancel };
  };

  test('it has the title, the body and the two buttons, and Cancel calls back', () => {
    const { onCancel } = open({ primaryDanger: true, focusSelector: '.gg-dialog-cancel' });
    expect(screen.getByText('Close pull request', { selector: 'h3' })).toBeInTheDocument();
    expect(document.querySelector('.pr-dialog')).not.toBeNull();
    expect(document.querySelector('.gg-dialog-primary-danger')).not.toBeNull();
    fireEvent.click(first(document, '.gg-dialog-cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  test('Enter on a button presses that button, and does not reach the form', () => {
    const { onSubmit } = open({ focusSelector: '.gg-dialog-cancel' });
    const cancel = first(document, '.gg-dialog-cancel');
    cancel.focus();
    const seen = vi.fn();
    document.addEventListener('keydown', seen);
    act(() => {
      cancel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    expect(seen).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
    document.removeEventListener('keydown', seen);
  });

  test('another key, or Enter outside a button, goes through', () => {
    open();
    const seen = vi.fn();
    document.addEventListener('keydown', seen);
    document.body.focus();
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    });
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(seen).toHaveBeenCalledTimes(2);
    const outside = document.createElement('button');
    document.body.append(outside);
    outside.focus();
    act(() => {
      outside.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(seen).toHaveBeenCalledTimes(3);
    document.removeEventListener('keydown', seen);
  });
});
