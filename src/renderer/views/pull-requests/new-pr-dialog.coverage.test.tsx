// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New pull request… (new-pr-dialog.tsx): the fields, the branches offered as one
// types, what is checked before GitHub is asked, and what happens after.
import '../../../../testing/pull-requests-page-setup';
import { act } from 'react';
import { fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { openNewPullRequest } from './new-pr-dialog';
import type { NewPrAnswer, NewPrApi, NewPrFields } from './new-pr-dialog';
import type { BranchesResult } from './detail-dialogs';
import { first } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const settle = () =>
  act(async () => {
    await wait(0);
  });

// A dialog left open keeps its React root, and with it a question about the branches that waits 250 ms: every one is
// closed, or that question is answered after the file's window is gone ("window is not defined", as CI saw it).
const closeAll = () => {
  for (const cancel of document.querySelectorAll<HTMLElement>('.gg-dialog-cancel'))
    act(() => {
      cancel.click();
    });
};
afterEach(() => {
  closeAll();
  document.body.innerHTML = '';
});

const field = (id: string): HTMLInputElement & HTMLTextAreaElement => unchecked<HTMLInputElement & HTMLTextAreaElement>(document.getElementById(id));
/** Types into a field the way the user does: the base and the description answer to `change`, the others to `input`. */
const type = async (id: string, value: string): Promise<void> => {
  await act(async () => {
    const event = id === 'pr-new-base' || id === 'pr-new-body' ? fireEvent.change : fireEvent.input;
    event(field(id), { target: { value } });
    await Promise.resolve();
  });
};
const submit = async () => {
  await act(async () => {
    first(document, '.gg-dialog-primary').click();
    await wait(0);
  });
};
const options = () => [...document.querySelectorAll('#pr-new-branches option')].map((o) => o.getAttribute('value'));

type Seen = { asked: (string | null)[]; created: NewPrFields[]; made: NonNullable<NewPrAnswer>[]; closed: number };

function open(read: (query: string | null) => Promise<BranchesResult>, create: (fields: NewPrFields) => Promise<NewPrAnswer>): Seen {
  const seen: Seen = { asked: [], created: [], made: [], closed: 0 };
  const api: NewPrApi = {
    branches: (query) => {
      seen.asked.push(query);
      return read(query);
    },
    create: (fields) => {
      seen.created.push(fields);
      return create(fields);
    },
  };
  openNewPullRequest({
    repo: 'acme/widgets',
    api,
    onCreated: (answer) => {
      seen.made.push(answer);
    },
    onClosed: () => {
      seen.closed += 1;
    },
  });
  return seen;
}

const BRANCHES = { ok: true, branches: ['develop', 'main'], defaultBranch: 'main' };
const MADE = { ok: true, message: 'Pull request #12 created.', number: 12, url: 'https://github.com/acme/widgets/pull/12' };

describe('New pull request', () => {
  test('opens on the compare branch, asks for the branches once, and fills the base with the default one', async () => {
    const seen = open(
      () => Promise.resolve(BRANCHES),
      () => Promise.resolve(MADE),
    );
    expect(document.querySelector('.gg-dialog.pr-dialog h3')?.textContent).toBe('New pull request');
    expect(document.querySelector('.pr-dialog-branches')?.textContent).toBe('acme/widgets');
    expect(document.activeElement?.id).toBe('pr-new-head');
    await settle();
    expect(seen.asked).toEqual([null]);
    expect(field('pr-new-base').value).toBe('main');
    expect(options()).toEqual(['develop', 'main']);
  });

  test('a base the user typed first is not replaced by the default, and a repository with no default leaves it empty', async () => {
    let answer: (value: BranchesResult) => void = () => {};
    open(
      () =>
        new Promise<BranchesResult>((resolve) => {
          answer = resolve;
        }),
      () => Promise.resolve(MADE),
    );
    await type('pr-new-base', 'release');
    await act(async () => {
      answer(BRANCHES);
      await wait(0);
    });
    expect(field('pr-new-base').value).toBe('release');
    closeAll();
    open(
      () => Promise.resolve({ ok: true, branches: ['a'] }),
      () => Promise.resolve(MADE),
    );
    await settle();
    expect(field('pr-new-base').value).toBe('');
    expect(options()).toEqual(['a']);
    closeAll();
    open(
      () => Promise.resolve({ ok: true }),
      () => Promise.resolve(MADE),
    );
    await settle();
    expect(options()).toEqual([]);
  });

  test('typing in either branch field asks again 250 ms after the last key, and what was offered stays offered', async () => {
    const seen = open(
      (query) => Promise.resolve(query ? { ok: true, branches: ['feature/x'] } : BRANCHES),
      () => Promise.resolve(MADE),
    );
    await settle();
    await act(async () => {
      await type('pr-new-head', 'fea');
      await wait(100);
      await type('pr-new-head', 'feature');
      await wait(320);
    });
    expect(seen.asked).toEqual([null, 'feature']);
    expect(options()).toEqual(['feature/x', 'develop', 'main']);
    await act(async () => {
      await type('pr-new-base', ' ');
      await wait(320);
    });
    expect(seen.asked).toEqual([null, 'feature', null]);
  });

  test("an answer that is not ok shows why, with GitHub's words or ours, and the next good one clears it", async () => {
    const answers: BranchesResult[] = [{ ok: false, error: 'rate limited' }, { ok: false }, BRANCHES];
    open(
      () => Promise.resolve(unchecked<BranchesResult>(answers.shift())),
      () => Promise.resolve(MADE),
    );
    await settle();
    expect(document.querySelector('.gg-field-hint.is-error')?.textContent).toBe('rate limited');
    await act(async () => {
      await type('pr-new-head', 'a');
      await wait(320);
    });
    expect(document.querySelector('.gg-field-hint.is-error')?.textContent).toBe('The branches could not be read.');
    await act(async () => {
      await type('pr-new-head', 'b');
      await wait(320);
    });
    expect(document.querySelector('.gg-field-hint.is-error')).toBeNull();
  });

  test('an answer that comes after a newer question, or after the dialog closed, is dropped', async () => {
    const pending: ((value: BranchesResult) => void)[] = [];
    const seen = open(
      () =>
        new Promise<BranchesResult>((resolve) => {
          pending.push(resolve);
        }),
      () => Promise.resolve(MADE),
    );
    await act(async () => {
      await type('pr-new-head', 'x');
      await wait(320);
    });
    expect(seen.asked).toEqual([null, 'x']);
    await act(async () => {
      pending.at(1)?.({ ok: true, branches: ['new'] });
      pending.at(0)?.({ ok: true, branches: ['old'], defaultBranch: 'old' });
      await wait(0);
    });
    expect(options()).toEqual(['new']);
    expect(field('pr-new-base').value).toBe('');
    await act(async () => {
      first(document, '.gg-dialog-cancel').click();
      await wait(0);
    });
    await act(async () => {
      pending.push(() => {});
      await wait(0);
    });
    expect(document.querySelector('.gg-dialog-overlay')).toBeNull();
  });

  test('Create asks for each missing piece before it asks GitHub', async () => {
    const seen = open(
      () => Promise.resolve({ ok: true, branches: [] }),
      () => Promise.resolve(MADE),
    );
    await settle();
    const error = () => document.querySelector('.gg-dialog-error')?.textContent;
    await submit();
    expect(error()).toBe('Name the branch to merge.');
    await type('pr-new-head', 'feat/x');
    await submit();
    expect(error()).toBe('Name the branch to merge into.');
    await type('pr-new-base', 'feat/x');
    await submit();
    expect(error()).toBe('Choose two different branches.');
    await type('pr-new-base', 'main');
    await submit();
    expect(error()).toBe('Write a title.');
    expect(seen.created).toEqual([]);
  });

  test('Create sends the fields, closes the dialog and hands the answer to the tab', async () => {
    const seen = open(
      () => Promise.resolve(BRANCHES),
      () => Promise.resolve(MADE),
    );
    await settle();
    await type('pr-new-head', 'feat/x');
    await type('pr-new-title', 'Add x');
    await type('pr-new-body', 'Why');
    act(() => {
      field('pr-new-draft').click();
    });
    await submit();
    expect(seen.created).toEqual([{ base: 'main', head: 'feat/x', title: 'Add x', body: 'Why', draft: true }]);
    expect(seen.made).toEqual([MADE]);
    expect(seen.closed).toBe(1);
    expect(document.querySelector('.gg-dialog-overlay')).toBeNull();
  });

  test("GitHub's refusal, or none worth the name, stays in the dialog and nothing is handed over", async () => {
    const answers: NewPrAnswer[] = [{ error: 'A pull request already exists.' }, null];
    const seen = open(
      () => Promise.resolve(BRANCHES),
      () => Promise.resolve(answers.shift()),
    );
    await settle();
    await type('pr-new-head', 'feat/x');
    await type('pr-new-title', 'Add x');
    await submit();
    expect(document.querySelector('.gg-dialog-error')?.textContent).toBe('A pull request already exists.');
    await submit();
    expect(document.querySelector('.gg-dialog-error')?.textContent).toBe('GitHub did not create the pull request.');
    expect(seen.made).toEqual([]);
    expect(seen.closed).toBe(0);
    expect(document.querySelector('.gg-dialog-overlay')).not.toBeNull();
  });

  test('Cancel closes it and tells the tab', async () => {
    const seen = open(
      () => Promise.resolve(BRANCHES),
      () => Promise.resolve(MADE),
    );
    await act(async () => {
      first(document, '.gg-dialog-cancel').click();
      await wait(0);
    });
    expect(seen.closed).toBe(1);
    expect(document.querySelector('.gg-dialog-overlay')).toBeNull();
  });
});
