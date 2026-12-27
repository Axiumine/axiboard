// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// tab.tsx, the title of a pull request edited in its row: the pencil, the field, Enter and Escape, what a
// refusal says, and what the row and the open pull request show once GitHub took the new title.
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { prFocusTitle, prRepoData, prRepoState, prSaveTitle, prTabState, rowLiveFor } from './tab';
import type { Pr, PrRepoData } from './tab';
import { PrTabCtl } from './tab-ctl';
import { prdState } from './detail';
import { installApi, installSeams, listAnswer, mountTab, one, pr, settle, REPO_A } from '../../../../testing/pull-requests-tab-coverage-kit';
import type { Mounted, Seams } from '../../../../testing/pull-requests-tab-coverage-kit';
import { partly, unchecked } from '../../../../testing/stand-in';
import { instance } from '../../../../testing/must';

let current: Mounted | null = null;
let seams: Seams | null = null;
afterEach(() => {
  current?.cleanup();
  current = null;
  seams?.restore();
  seams = null;
  cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  delete unchecked<{ api?: unknown }>(window).api;
});

async function open(options?: Parameters<typeof mountTab>[0]): Promise<Mounted> {
  current?.cleanup();
  current = await mountTab(options);
  return current;
}

const TITLED = (extra: Record<string, unknown> = {}) => ({
  getPullRequests: () => Promise.resolve(listAnswer([pr(7, { title: 'Add widgets' })])),
  editPullRequest: () => Promise.resolve({ ok: true }),
  ...extra,
});
const field = (t: Mounted): HTMLInputElement => instance(one('.pr-item[data-pr="7"] .pr-title-input', t.body), HTMLInputElement);
const edit = async (t: Mounted): Promise<void> => {
  act(() => {
    fireEvent.click(one('.pr-item[data-pr="7"] [data-act="title-edit"]', t.body));
  });
  await settle();
};
const press = async (input: HTMLInputElement, key: string): Promise<void> => {
  act(() => {
    fireEvent.keyDown(input, { key });
  });
  await settle();
};
const type = (input: HTMLInputElement, text: string): void => {
  act(() => {
    fireEvent.input(input, { target: { value: text } });
  });
};

describe('the pencil and the field', () => {
  test('the pencil opens the title in a field with the focus, Escape gives it up, a click on the field does not open the row', async () => {
    const t = await open({ answers: TITLED() });
    await edit(t);
    expect(field(t).value).toBe('Add widgets');
    expect(document.activeElement).toBe(field(t));
    act(() => {
      fireEvent.click(field(t));
    });
    expect(one('.pr-item[data-pr="7"]', t.body).classList.contains('open')).toBe(false);
    await press(field(t), 'Escape');
    expect(t.body.querySelector('.pr-title-input')).toBeNull();
    expect(one('.pr-item[data-pr="7"] .pr-title', t.body).textContent).toBe('Add widgets');
    expect(prRepoState(t.project.id, t.state, REPO_A).titleEdit).toBeNull();
    expect(t.api.editPullRequest).not.toHaveBeenCalled();
  });

  test('a row without a title has an empty field', async () => {
    const t = await open({ answers: TITLED({ getPullRequests: () => Promise.resolve(listAnswer([pr(7, { title: undefined })])) }) });
    await edit(t);
    expect(field(t).value).toBe('');
  });

  test('the field is focused unless it is disabled or there is none', () => {
    prFocusTitle(null);
    const row = document.createElement('div');
    const input = row.appendChild(document.createElement('input'));
    input.className = 'pr-title-input';
    document.body.append(row);
    input.disabled = true;
    prFocusTitle(row);
    expect(document.activeElement).not.toBe(input);
    input.disabled = false;
    input.value = 'abc';
    prFocusTitle(row);
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(3);
    prFocusTitle(document.createElement('div'));
  });
});

describe('saving the title', () => {
  test('Enter sends the new title; the row, the lists and the open pull request take it, and the list is read again', async () => {
    let reads = 0;
    const t = await open({ answers: TITLED({ getPullRequests: () => (++reads === 1 ? Promise.resolve(listAnswer([pr(7, { title: 'Add widgets' })])) : new Promise(() => undefined)) }) });
    const data = prRepoState(t.project.id, t.state, REPO_A);
    const conversation = { pr: { title: 'Add widgets' } };
    Object.assign(prdState(data, pr(7)), { conversation });
    await edit(t);
    type(field(t), '  New widgets  ');
    await press(field(t), 'Enter');
    expect(t.api.editPullRequest).toHaveBeenCalledWith(t.project.id, REPO_A, { remote: 'origin', kind: 'title', pullRequestId: 'PR_7', title: 'New widgets' });
    expect(data.open?.items.at(0)?.title).toBe('New widgets');
    expect(conversation.pr.title).toBe('New widgets');
    expect(data.titleEdit).toBeNull();
    expect(data.drafts.has('title:7')).toBe(false);
    expect(t.body.querySelector('.pr-title-input')).toBeNull();
    expect(t.api.getPullRequests).toHaveBeenCalledTimes(2);
  });

  test('an empty title is refused in the field, an unchanged one only closes it, a row without an id asks for a refresh', async () => {
    const t = await open({ answers: TITLED({ getPullRequests: () => Promise.resolve(listAnswer([pr(7, { title: 'Add widgets' }), pr(6, { id: undefined })])) }) });
    await edit(t);
    type(field(t), '   ');
    await press(field(t), 'Enter');
    expect(one('.pr-title-error', t.body).textContent).toBe('A title cannot be empty.');
    expect(document.activeElement).toBe(field(t));
    type(field(t), 'Add widgets');
    await press(field(t), 'Enter');
    expect(t.body.querySelector('.pr-title-input')).toBeNull();
    act(() => {
      fireEvent.click(one('.pr-item[data-pr="6"] [data-act="title-edit"]', t.body));
    });
    await settle();
    const input = instance(one('.pr-item[data-pr="6"] .pr-title-input', t.body), HTMLInputElement);
    type(input, 'Another');
    await press(input, 'Enter');
    expect(one('.pr-item[data-pr="6"] .pr-title-error', t.body).textContent).toBe('Refresh the list, then try again.');
    expect(t.api.editPullRequest).not.toHaveBeenCalled();
  });

  test("GitHub's refusal stays beside the field, with a default words when it gives none; Save and the mouse work too", async () => {
    const answers = [{ ok: false, error: 'Resource not accessible' }, { ok: false }];
    const t = await open({ answers: TITLED({ editPullRequest: () => Promise.resolve(answers.shift()) }) });
    await edit(t);
    type(field(t), 'Other');
    await press(field(t), 'Enter');
    expect(one('.pr-title-error', t.body).textContent).toBe('Resource not accessible');
    expect(field(t).value).toBe('Other');
    const save = one('.pr-item[data-pr="7"] [data-act="title-save"]', t.body);
    act(() => {
      fireEvent.mouseDown(save);
    });
    act(() => {
      fireEvent.click(save);
    });
    await settle();
    expect(one('.pr-title-error', t.body).textContent).toBe('GitHub did not take the title.');
    expect(t.api.editPullRequest).toHaveBeenCalledTimes(2);
  });
});

describe('prSaveTitle itself', () => {
  const setup = (): { data: PrRepoData; run: (item: Pr) => Promise<void>; project: { id: string }; state: ReturnType<typeof prTabState> } => {
    // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_insecure_random_generator -- a unique id for a test, not a secret
    const project = { id: `title-${Math.random()}` };
    seams = installSeams(project, [REPO_A]);
    const state = prTabState(project.id);
    state.repositories = [{ path: REPO_A }];
    state.selectedRepo = REPO_A;
    const data = prRepoState(project.id, state, REPO_A);
    return { data, project, state, run: (item) => prSaveTitle(project, state, REPO_A, item) };
  };

  test("nothing is saved when no edit is open, when it is another row's, or while it is being saved", async () => {
    const { data, run } = setup();
    installApi({ editPullRequest: () => Promise.resolve({ ok: true }) });
    await run(pr(7));
    data.titleEdit = { number: 8, busy: false, error: '' };
    await run(pr(7));
    data.titleEdit = { number: 7, busy: true, error: '' };
    await run(pr(7));
    expect(window.api.editPullRequest).not.toHaveBeenCalled();
  });

  test('without a draft the title of the row is the text; an answer for a repository since replaced is dropped', async () => {
    const { data, project, state, run } = setup();
    const slow: ((value: unknown) => void)[] = [];
    window.api = partly<typeof window.api>({
      editPullRequest: () =>
        new Promise((resolve) => {
          slow.push(resolve);
        }),
    });
    const row = pr(7, { title: 'Same' });
    data.titleEdit = { number: 7, busy: false, error: '' };
    await run(row);
    expect(data.titleEdit).toBeNull();
    data.titleEdit = { number: 7, busy: false, error: '' };
    data.drafts.set('title:7', 'Changed');
    const pending = run(row);
    expect(data.titleEdit).toEqual({ number: 7, busy: true, error: '' });
    state.repos.set(REPO_A, prRepoData());
    slow.at(0)?.({ ok: true });
    await pending;
    expect(row.title).toBe('Same');
    expect(prRepoState(project.id, state, REPO_A)).not.toBe(data);
  });

  test('a pull request that is only in the pages takes the new title too; one open elsewhere keeps its own', async () => {
    const { data, run } = setup();
    installApi({ editPullRequest: () => Promise.resolve({ ok: true }), getPullRequests: () => new Promise(() => undefined) });
    const closed = pr(3, { state: 'CLOSED', title: 'Old' });
    data.page = { ...data.page, items: [closed], loaded: true };
    data.titleEdit = { number: 3, busy: false, error: '' };
    data.drafts.set('title:3', 'Renamed');
    data.open = { repo: {}, items: [pr(4, { title: 'Keeps' })], totalCount: 1, truncated: false };
    await run(closed);
    expect(data.page.items.at(0)?.title).toBe('Renamed');
    expect(data.open).toMatchObject({ items: [{ title: 'Keeps' }] });
    data.open = null;
    Reflect.deleteProperty(data, 'page');
    Reflect.deleteProperty(data, 'detail');
    data.titleEdit = { number: 3, busy: false, error: '' };
    data.drafts.set('title:3', 'Again');
    await expect(run(pr(3, { title: 'Renamed' }))).resolves.toBeUndefined();
  });
});

describe("the row's live handlers", () => {
  test('the pencil starts the draft with the title, or nothing; typing keeps the text; Cancel takes the edit away', () => {
    // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_insecure_random_generator -- a unique id for a test, not a secret
    const project = { id: `live-${Math.random()}` };
    seams = installSeams(project, [REPO_A]);
    const state = prTabState(project.id);
    const ctl = new PrTabCtl(project, state, document.createElement('div'));
    const live = rowLiveFor(ctl, REPO_A, { number: 9 });
    const data = prRepoState(project.id, state, REPO_A);
    live.editTitle();
    expect(data.titleEdit).toEqual({ number: 9, busy: false, error: '' });
    expect(data.drafts.get('title:9')).toBe('');
    live.titleInput('typed');
    expect(data.drafts.get('title:9')).toBe('typed');
    live.cancelTitle();
    expect(data.titleEdit).toBeNull();
    expect(data.drafts.has('title:9')).toBe(false);
    const sent = { ...pr(5) };
    Reflect.deleteProperty(sent, 'url');
    const quiet = rowLiveFor(ctl, REPO_A, sent);
    window.api = partly<typeof window.api>({});
    expect(() => {
      quiet.copyUrl();
      quiet.openWindow();
      quiet.openBrowser();
    }).not.toThrow();
    delete unchecked<{ api?: unknown }>(window).api;
    expect(() => {
      quiet.copyUrl();
      quiet.openWindow();
      quiet.openBrowser();
    }).not.toThrow();
  });
});
