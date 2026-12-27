// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// tab.tsx, the edges of painting: a repaint that waits for the field in use, one that leaves a focused
// choice alone, a body or a tab that is gone, the page the list is painted for, and the window's focus.
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  installPullRequestsFocus,
  listDeps,
  prAfterTexts,
  prCloseFilterMenu,
  prOpenCheckMenu,
  prActiveBody,
  prLoadPage,
  prMultiEntries,
  prOpenOnHits,
  prPaint,
  prPaintList,
  prPaintMultiList,
  prQueueRepaint,
  prRepaintDetail,
  prRepaintItem,
  prRepaintNow,
  prRepoData,
  prRepoState,
  prSetFilter,
  prShownView,
  prTabState,
} from './tab';
import { pageDeps } from './page-deps';
import { prParseSearch } from './search';
import { REPO_A, REPO_B, all, listAnswer, mountTab, one, pageAnswer, pr, settle } from '../../../../testing/pull-requests-tab-coverage-kit';
import type { Mounted } from '../../../../testing/pull-requests-tab-coverage-kit';
import { unchecked } from '../../../../testing/stand-in';
import { callsOf, instance } from '../../../../testing/must';

let current: Mounted | null = null;
afterEach(() => {
  current?.cleanup();
  current = null;
  cleanup();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete unchecked<{ api?: unknown }>(window).api;
});

async function open(options?: Parameters<typeof mountTab>[0]): Promise<Mounted> {
  current?.cleanup();
  current = await mountTab(options);
  return current;
}

const both = (state: { repositories: { path: string }[] | null; selectedRepo: string | null; selectedRepos: string[] }): void => {
  state.repositories = [{ path: REPO_A }, { path: REPO_B }];
  state.selectedRepo = REPO_A;
  state.selectedRepos = [REPO_A, REPO_B];
};
const ONE = { getPullRequests: () => Promise.resolve(listAnswer([pr(7, { title: 'Add widgets' })])) };

describe('what the list is given', () => {
  test("the search's marks and the words where it found its words come from the page's helpers", () => {
    const deps = listDeps();
    expect(deps.markHtml?.('Add widgets', prParseSearch('widget'))).toContain('<mark');
    const where = { body: true, comments: 2, files: ['a.ts'] };
    expect(deps.whereText?.(where)).toBe('description, 2 comments and 1 file');
  });

  test('a view over data that has no texts yet still searches', () => {
    const bare = { open: { repo: {}, items: [pr(7, { title: 'Add widgets' })], totalCount: 1, truncated: false }, page: prRepoData().page };
    const view = prShownView(bare, { search: 'widgets' });
    expect(view.items.map((item) => item.number)).toEqual([7]);
    expect(view.unread).toBe(1);
  });

  test('a repository whose path is empty has no color of its own, and is still the one shown', () => {
    const state = prTabState('empty-path');
    state.repositories = [{ path: '' }];
    const [entry] = prMultiEntries({ id: 'empty-path', folders: [] }, state);
    expect(entry).toMatchObject({ path: '', index: 0, tag: { color: '', title: '' } });
  });

  test('a page without a document, or a document that cannot look up an element, has no body', () => {
    vi.stubGlobal('document', undefined);
    expect(prActiveBody({ id: 'p' })).toBeNull();
    vi.unstubAllGlobals();
    Object.defineProperty(document, 'getElementById', { value: undefined, configurable: true });
    try {
      expect(prActiveBody({ id: 'p' })).toBeNull();
    } finally {
      Reflect.deleteProperty(document, 'getElementById');
    }
    expect(prActiveBody({ id: 'p' })).toBeNull();
  });
});

describe('painting from nothing', () => {
  test('a repository with an empty path is the one painted, and its first read is waited for', async () => {
    const t = await open({ draw: false, answers: ONE });
    t.state.repositories = [{ path: '' }];
    t.state.selectedRepo = null;
    act(() => {
      prPaint(t.project, t.state, t.body);
    });
    expect(t.state.selectedRepo).toBe('');
    expect(t.body.textContent).toContain('Reading pull requests…');
    expect(t.api.getPullRequests).not.toHaveBeenCalled();
  });

  test('a state without repositories is painted as a project without folders', async () => {
    const t = await open({ draw: false, answers: ONE });
    t.state.repositories = null;
    act(() => {
      prPaint(t.project, t.state, t.body);
    });
    expect(t.body.textContent).toContain('No folders attached');
  });

  test('the field the focus left runs the repaint that waited, after a moment', async () => {
    const t = await open({ answers: ONE });
    const data = prRepoState(t.project.id, t.state, REPO_A);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    data.listPending = true;
    act(() => {
      unchecked<{ onfocusout: () => void }>(t.body).onfocusout();
    });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    vi.useRealTimers();
    expect(data.listPending).toBe(false);
  });
});

describe('a repaint that waits', () => {
  const editTitle = async (t: Mounted, row: string): Promise<void> => {
    act(() => {
      fireEvent.click(one(`${row} [data-act="title-edit"]`, t.body));
    });
    await settle();
  };

  test('the list is not painted again under a field in use; it is when the focus has left', async () => {
    const t = await open({ answers: ONE });
    const data = prRepoState(t.project.id, t.state, REPO_A);
    await editTitle(t, '.pr-item[data-pr="7"]');
    const input = instance(one('.pr-title-input', t.body), HTMLInputElement);
    act(() => {
      prPaintList(t.project, t.state, t.body);
    });
    expect(data.listPending).toBe(true);
    expect(one('.pr-title-input', t.body)).toBe(input);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    act(() => {
      unchecked<{ onfocusout: () => void }>(t.body).onfocusout();
    });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(data.listPending).toBe(true);
    input.blur();
    act(() => {
      unchecked<{ onfocusout: () => void }>(t.body).onfocusout();
    });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    vi.useRealTimers();
    expect(data.listPending).toBe(false);
  });

  test('the same over several repositories: the primary one holds the flag', async () => {
    const t = await open({ repos: [REPO_A, REPO_B], prepare: both, answers: { getPullRequests: (_p: string, repo: string) => Promise.resolve(listAnswer([pr(repo === REPO_A ? 7 : 8)])) } });
    await editTitle(t, '.pr-item[data-repo="1"][data-pr="8"]');
    act(() => {
      prPaintList(t.project, t.state, t.body);
    });
    expect(prRepoState(t.project.id, t.state, REPO_A).listPending).toBe(true);
    expect(prRepoState(t.project.id, t.state, REPO_B).listPending).toBe(false);
  });

  test('a body that was never drawn into is left as it is, whatever is asked of it', async () => {
    const t = await open({ repos: [REPO_A, REPO_B], prepare: both, answers: ONE });
    const bare = document.createElement('div');
    const list = bare.appendChild(document.createElement('div'));
    expect(() => {
      prPaintList(t.project, t.state, bare);
      prPaintMultiList(t.project, t.state, bare, list);
      prRepaintNow(t.project, t.state, bare);
    }).not.toThrow();
    expect(list.childNodes).toHaveLength(0);
    t.state.repositories = [];
    expect(() => {
      prRepaintNow(t.project, t.state, t.body);
    }).not.toThrow();
  });

  test('a repaint queued, then the body gone, paints nothing; one for a focused Remote choice leaves the choice be', async () => {
    const remotes = [
      { name: 'origin', slug: 'acme/widgets' },
      { name: 'fork', slug: 'me/widgets' },
    ];
    const t = await open({ answers: { getPullRequests: () => Promise.resolve(listAnswer([pr(7)], { remotes })) } });
    const select = one('#pr-remote', t.body);
    select.focus();
    act(() => {
      prRepaintNow(t.project, t.state, t.body);
    });
    expect(one('#pr-remote', t.body)).toBe(select);
    select.blur();
    act(() => {
      prRepaintNow(t.project, t.state, t.body);
    });
    expect(one('#pr-remote', t.body)).not.toBe(select);
    prQueueRepaint(t.project, t.state);
    prQueueRepaint(t.project, t.state);
    t.body.remove();
    await settle();
    expect(t.state.repaintQueued).toBe(false);
  });
});

describe('painting one row and its detail', () => {
  test('a row whose repository is not read any more, or whose texts are not there, is painted from what is left', async () => {
    const t = await open({
      prepare: (state) => {
        state.filter = ['closed'];
      },
      answers: { getPullRequests: () => Promise.resolve(listAnswer([])), getPullRequestsPage: () => Promise.resolve(pageAnswer([pr(3, { state: 'CLOSED', title: 'Closed widgets' })])) },
    });
    const data = prRepoState(t.project.id, t.state, REPO_A);
    data.open = null;
    t.state.search = 'widgets';
    Reflect.deleteProperty(data, 'texts');
    act(() => {
      expect(prRepaintItem(t.project, t.state, REPO_A, 3)).toBe(one('.pr-item[data-pr="3"]', t.body));
    });
    expect(one('.pr-item[data-pr="3"] .pr-title', t.body).innerHTML).toContain('<mark');
    expect(all('[data-act="merge"]', t.body)).toHaveLength(0);
    prOpenOnHits(data, t.state, pr(3, { title: 'Closed widgets' }));
  });

  test('the detail of a row is painted again only for a row that is open and on screen', async () => {
    const t = await open({ answers: ONE });
    const data = prRepoState(t.project.id, t.state, REPO_A);
    const row = pr(7);
    expect(() => {
      prRepaintDetail(t.project, t.state, REPO_A, row);
      prRepaintDetail(t.project, t.state, REPO_B, row);
      prRepaintDetail({ id: 'elsewhere' }, t.state, REPO_A, row);
    }).not.toThrow();
    data.expanded.add(99);
    expect(() => {
      prRepaintDetail(t.project, t.state, REPO_A, pr(99));
    }).not.toThrow();
    data.expanded.add(7);
    expect(() => {
      act(() => {
        prRepaintDetail(t.project, t.state, REPO_A, row);
      });
    }).not.toThrow();
  });
});

describe('texts that come when nothing is searched', () => {
  test('a list that shows what it showed is left alone, and no texts are asked for', async () => {
    const t = await open({ answers: { getPullRequests: () => Promise.resolve(listAnswer([pr(7), pr(6)])), getPullRequestTexts: () => Promise.resolve({ ok: true, items: [] }) } });
    const rows = all('.pr-item', t.body);
    act(() => {
      prAfterTexts(t.project, t.state, REPO_A);
    });
    expect(all('.pr-item', t.body)).toEqual(rows);
    expect(t.api.getPullRequestTexts).not.toHaveBeenCalled();
  });
});

describe('Refresh', () => {
  test('the button reads the list again, says so while it does, and the notice goes away when it is done', async () => {
    const t = await open({ answers: ONE });
    act(() => {
      fireEvent.click(one('#pr-refresh', t.body));
    });
    expect(one('#pr-notice', t.body).textContent).toBe('Reading pull requests…');
    await settle();
    expect(t.api.getPullRequests).toHaveBeenCalledTimes(2);
    expect(t.body.querySelector('.wt-notice')).toBeNull();
  });
});

describe('the menus of checkboxes', () => {
  test('People lists the authors with how many each wrote; choosing one narrows the list, Everyone takes it away', async () => {
    const answers = { getPullRequests: () => Promise.resolve(listAnswer([pr(7, { author: 'dev-one' }), pr(6, { author: 'dev-two' }), pr(5, { author: 'dev-two' })])) };
    const t = await open({ answers });
    act(() => {
      fireEvent.click(one('#pr-people', t.body));
    });
    expect(all('.pr-people-menu .pr-person-name').map((name) => name.textContent)).toEqual(['dev-two', 'dev-one']);
    expect(all('.pr-people-menu .pr-person-count').map((count) => count.textContent)).toEqual(['2', '1']);
    act(() => {
      fireEvent.click(one('.pr-people-menu input[data-login="dev-one"]'));
    });
    expect(t.state.people).toEqual(['dev-one']);
    expect(all('.pr-item', t.body).map((row) => row.getAttribute('data-pr'))).toEqual(['7']);
    expect(one('#pr-people-label', t.body).textContent).toBe('dev-one');
    act(() => {
      fireEvent.click(one('.pr-people-menu [data-act="everyone"]'));
    });
    expect(t.state.people).toEqual([]);
    expect(all('.pr-item', t.body)).toHaveLength(3);
    act(() => {
      fireEvent.click(one('#pr-people', t.body));
    });
    expect(document.querySelector('.pr-people-menu')).toBeNull();
  });

  test('a menu opened under a button marks it expanded until it is closed', () => {
    const button = document.body.appendChild(document.createElement('button'));
    let painted: HTMLElement | null = null;
    act(() => {
      painted = prOpenCheckMenu(button, 'mine', (menu) => {
        menu.append('content');
      });
    });
    expect(painted).toBe(document.querySelector('.pr-filter-menu.mine'));
    expect(button.getAttribute('aria-expanded')).toBe('true');
    act(() => {
      prCloseFilterMenu();
    });
    expect(document.querySelector('.pr-filter-menu')).toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    act(() => {
      prCloseFilterMenu();
    });
  });
});

describe('the filter and the pages', () => {
  test('a filter that needs pages reads them for the repositories that were read, once', async () => {
    const t = await open({ repos: [REPO_A, REPO_B], prepare: both, answers: { getPullRequests: (_p: string, repo: string) => Promise.resolve(repo === REPO_A ? listAnswer([pr(7)]) : { ok: false, error: 'B is down' }), getPullRequestsPage: () => Promise.resolve(pageAnswer([])) } });
    act(() => {
      prSetFilter(t.project, t.state, t.body, ['open', 'closed']);
    });
    await settle();
    expect(t.api.getPullRequestsPage).toHaveBeenCalledTimes(1);
    expect(callsOf(t.api.getPullRequestsPage).at(0)?.at(1)).toBe(REPO_A);
    act(() => {
      prSetFilter(t.project, t.state, t.body, ['open', 'closed']);
    });
    await settle();
    expect(t.api.getPullRequestsPage).toHaveBeenCalledTimes(1);
    act(() => {
      prSetFilter(t.project, t.state, document.createElement('div'), ['open']);
    });
    expect(t.state.filter).toEqual(['open']);
  });

  test('a state without People reads pages of the size of no one; a page asked for more with no items adds none', async () => {
    const t = await open({ draw: false, answers: { getPullRequestsPage: () => Promise.resolve({ ok: true, hasNextPage: true, endCursor: 'E' }) } });
    t.state.filter = ['closed'];
    Reflect.deleteProperty(t.state, 'people');
    await prLoadPage(t.project, t.state, REPO_A);
    expect(t.api.getPullRequestsPage).toHaveBeenLastCalledWith(t.project.id, REPO_A, { states: ['CLOSED'], first: 10 });
    await prLoadPage(t.project, t.state, REPO_A, { more: true });
    expect(t.api.getPullRequestsPage).toHaveBeenLastCalledWith(t.project.id, REPO_A, { states: ['CLOSED'], first: 10, after: 'E' });
    expect(prRepoState(t.project.id, t.state, REPO_A).page.items).toEqual([]);
  });
});

describe('the window getting the focus back', () => {
  test('a page without a window, or a window that cannot listen, installs nothing', () => {
    vi.stubGlobal('window', undefined);
    expect(() => {
      installPullRequestsFocus();
    }).not.toThrow();
    vi.stubGlobal('window', {});
    expect(() => {
      installPullRequestsFocus();
    }).not.toThrow();
  });

  test('once installed, the focus reads what is old of the project on screen, and only that', async () => {
    const t = await open({ answers: ONE });
    installPullRequestsFocus();
    installPullRequestsFocus();
    const data = prRepoState(t.project.id, t.state, REPO_A);
    const focus = async (): Promise<void> => {
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await settle();
    };
    await focus();
    expect(t.api.getPullRequests).toHaveBeenCalledTimes(1);
    data.loadedAt = 1;
    t.state.dialogOpen = true;
    await focus();
    expect(t.api.getPullRequests).toHaveBeenCalledTimes(1);
    t.state.dialogOpen = false;
    const selected = vi.spyOn(pageDeps, 'selectedProject').mockReturnValue(undefined);
    await focus();
    expect(t.api.getPullRequests).toHaveBeenCalledTimes(1);
    selected.mockReturnValue({ id: t.project.id });
    vi.spyOn(pageDeps, 'projectTab').mockReturnValue('files');
    await focus();
    expect(t.api.getPullRequests).toHaveBeenCalledTimes(1);
    vi.spyOn(pageDeps, 'projectTab').mockReturnValue('git');
    await focus();
    expect(t.api.getPullRequests).toHaveBeenCalledTimes(2);
  });
});
