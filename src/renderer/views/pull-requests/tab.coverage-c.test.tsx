// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// t.tsx, the tab drawn into the page (one repository): how it is first drawn and drawn again, the
// repository tabs' choices, the Remote combo, what a click on a row does, the confirmations and Merge.
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { prConfirmDialog, prMergeDialog, prMergeParams, prOpenActionDialog, prRepoState, renderProjectPullRequestsTab } from './tab';
import { pageDeps, pageHas } from './page-deps';
import { gitTabState } from '../git-workspace/workspace';
import { HEAD_OID, REPO_A, REPO_B, all, listAnswer, mountTab, one, pageAnswer, pr, settle } from '../../../../testing/pull-requests-tab-coverage-kit';
import type { Mounted } from '../../../../testing/pull-requests-tab-coverage-kit';
import { unchecked } from '../../../../testing/stand-in';
import { callsOf, instance } from '../../../../testing/must';

let current: Mounted | null = null;
afterEach(() => {
  current?.cleanup();
  current = null;
  cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  pageHas.gitGraph = true;
  delete unchecked<{ api?: unknown }>(window).api;
});

/** The tab of a new project; the one before it, if any, is taken away. */
async function open(options?: Parameters<typeof mountTab>[0]): Promise<Mounted> {
  current?.cleanup();
  current = await mountTab(options);
  return current;
}

const click = async (element: Element): Promise<void> => {
  act(() => {
    fireEvent.click(element);
  });
  await settle();
};
const OPEN2 = { getPullRequests: () => Promise.resolve(listAnswer([pr(7), pr(6, { isDraft: true, title: 'Rework' })])) };

describe('drawing the tab', () => {
  test('a project without folders says so, and a folder that is no repository says so and is not read', async () => {
    let t = await open({
      repos: [],
      prepare: (state) => {
        state.repositories = [];
      },
    });
    expect(t.body.textContent).toContain('No folders attached');
    t = await open({
      prepare: (state) => {
        state.repositories = [{ path: REPO_A, git: false }];
        state.selectedRepo = REPO_A;
      },
    });
    expect(t.body.textContent).toContain('Not a Git repository');
    expect(t.body.textContent).toContain(REPO_A);
    expect(t.api.getPullRequests).not.toHaveBeenCalled();
  });

  test('the first draw reads the repositories, then paints the list with its summary, its filter and its rows', async () => {
    const t = await open({ draw: false, answers: OPEN2 });
    act(() => {
      renderProjectPullRequestsTab(t.project, t.body);
    });
    expect(t.body.textContent).toContain('Reading repositories…');
    await settle();
    expect(one('#pr-summary', t.body).textContent).toBe('acme/widgets · 1 open, 1 draft');
    expect(one('#pr-summary', t.body).title).toBe(REPO_A);
    expect(all('.pr-item', t.body).map((row) => row.getAttribute('data-pr'))).toEqual(['6', '7']);
    expect(one('#pr-filter-label', t.body).textContent).toBe('Open, Draft');
    expect(t.body.querySelector('#pr-remote')).toBeNull();
    expect(t.api.getPullRequests).toHaveBeenCalledWith(t.project.id, REPO_A, { maxAge: 60_000 });
  });

  test('the repository first shown is the one History chose, else the one Changes chose, else the first', async () => {
    const history = await open({
      repos: [REPO_A, REPO_B],
      prepare: () => {
        vi.spyOn(pageDeps, 'gitGraphState').mockReturnValue({ repositoryDropdownOrder: 'attachmentOrder', selectedRepo: REPO_B });
      },
    });
    expect(history.state.selectedRepo).toBe(REPO_B);
    let t = await open({
      repos: [REPO_A, REPO_B],
      prepare: (state, project) => {
        gitTabState(project.id).selectedRepo = REPO_B;
        expect(state.selectedRepo).toBeNull();
      },
    });
    expect(t.state.selectedRepo).toBe(REPO_B);
    t = await open({ repos: [REPO_A, REPO_B] });
    expect(t.state.selectedRepo).toBe(REPO_A);
    t = await open({
      repos: [REPO_A, REPO_B],
      prepare: () => {
        pageHas.gitGraph = false;
      },
    });
    expect(t.state.selectedRepo).toBe(REPO_A);
    expect(one('#pr-summary', t.body).title).toBe(REPO_A);
  });

  test('drawn again in a new body the tab moves there, the old one is let go; in the same body it is painted again', async () => {
    const t = await open({ answers: OPEN2 });
    const old = t.body;
    expect(all('.pr-item', old)).toHaveLength(2);
    const next = document.createElement('div');
    next.id = 'git-workspace-view';
    old.removeAttribute('id');
    document.body.appendChild(next);
    act(() => {
      renderProjectPullRequestsTab(t.project, next);
    });
    expect(all('.pr-item', next)).toHaveLength(2);
    expect(old.querySelector('.pr-item')).toBeNull();
    expect(next.className).toBe('git-workspace-view git-tab-body pr-tab-body');
    act(() => {
      renderProjectPullRequestsTab(t.project, next);
    });
    expect(all('.pr-item', next)).toHaveLength(2);
    expect(t.api.getPullRequests).toHaveBeenCalledTimes(1);
    next.remove();
  });

  test('folders attached since the list was read are read again, and a body gone meanwhile is not painted', async () => {
    const t = await open({
      draw: false,
      answers: OPEN2,
      prepare: (state) => {
        state.repositories = [{ path: REPO_A }];
        state.selectedRepo = REPO_A;
      },
    });
    const grown = [REPO_A, REPO_B];
    vi.spyOn(pageDeps, 'gitGraphRepoList').mockImplementation(() => grown.map((path) => ({ path })));
    vi.spyOn(pageDeps, 'gitGraphLoadRepositories').mockImplementation((_project, holder) => {
      holder.repositories = grown.map((path) => ({ path }));
      return Promise.resolve();
    });
    act(() => {
      renderProjectPullRequestsTab(t.project, t.body);
    });
    await settle();
    expect(all('.gg-repo-name', t.body).map((name) => name.textContent)).toEqual(['demo-a', 'demo-b']);
    expect(t.state.repositories?.map((repo) => repo.path)).toEqual(grown);
    const slow: (() => void)[] = [];
    vi.spyOn(pageDeps, 'gitGraphLoadRepositories').mockImplementation(
      (_project, holder) =>
        new Promise((resolve) => {
          slow.push(() => {
            holder.repositories = [{ path: REPO_A }];
            resolve();
          });
        }),
    );
    t.state.repositories = null;
    act(() => {
      renderProjectPullRequestsTab(t.project, t.body);
    });
    t.body.remove();
    slow.forEach((release) => release());
    await settle();
    expect(t.state.repositories).toEqual([{ path: REPO_A }]);
  });

  test('the Remote combo is there for a repository with two remotes; choosing one reads the list from it', async () => {
    const remotes = [
      { name: 'origin', slug: 'acme/widgets' },
      { name: 'fork', slug: 'me/widgets' },
    ];
    const setChosenRemote = vi.fn(() => Promise.resolve({ ok: true }));
    const t = await open({ answers: { getPullRequests: () => Promise.resolve(listAnswer([pr(7)], { remotes })), setChosenRemote } });
    const select = instance(one('#pr-remote', t.body), HTMLSelectElement);
    expect([...select.options].map((option) => option.textContent)).toEqual(['origin · acme/widgets', 'fork · me/widgets']);
    expect(select.value).toBe('origin');
    fireEvent.change(select, { target: { value: 'fork' } });
    await settle();
    expect(t.api.getPullRequests).toHaveBeenLastCalledWith(t.project.id, REPO_A, { remote: 'fork' });
    expect(setChosenRemote).toHaveBeenCalledWith({ projectId: t.project.id, service: 'github', path: REPO_A, remote: 'fork' });
  });

  test('the repository tabs: a name shows that repository alone, the checkbox adds one, the last one shown stays', async () => {
    const t = await open({ repos: [REPO_A, REPO_B], answers: { getPullRequests: (_p: string, repo: string) => Promise.resolve(listAnswer([pr(repo === REPO_A ? 7 : 8)])) } });
    expect(t.state.selectedRepos).toEqual([REPO_A]);
    expect(all('.pr-item', t.body).map((row) => row.getAttribute('data-pr'))).toEqual(['7']);
    expect(t.api.getPullRequests).toHaveBeenCalledTimes(1);
    await click(one('.gg-repo-check[data-index="1"]', t.body));
    expect(t.state.selectedRepos).toEqual([REPO_A, REPO_B]);
    expect(all('.pr-item', t.body).map((row) => `${row.getAttribute('data-repo')}:${row.getAttribute('data-pr')}`)).toEqual(['0:7', '1:8']);
    expect(all('.pr-repo', t.body).map((tag) => tag.textContent)).toEqual(['demo-a', 'demo-b']);
    expect(one('#pr-summary', t.body).textContent).toBe('2 repositories · 2 open');
    await click(one('.gg-repo-name[data-index="1"]', t.body));
    expect(t.state.selectedRepos).toEqual([REPO_B]);
    expect(t.state.selectedRepo).toBe(REPO_B);
    expect(all('.pr-item', t.body).map((row) => row.getAttribute('data-pr'))).toEqual(['8']);
    await click(one('.gg-repo-name[data-index="1"]', t.body));
    expect(t.state.selectedRepos).toEqual([REPO_B]);
    await click(one('.gg-repo-check[data-index="1"]', t.body));
    expect(t.state.selectedRepos).toEqual([REPO_B]);
    expect(t.api.getPullRequests).toHaveBeenCalledTimes(2);
  });
});

describe('a row', () => {
  test('a click opens it and a second one closes it; the tools before Merge copy the address and open the page', async () => {
    const t = await open({ answers: OPEN2 });
    const row = one('.pr-item[data-pr="7"] .pr-row', t.body);
    await click(row);
    expect(one('.pr-item[data-pr="7"]', t.body).classList.contains('open')).toBe(true);
    expect(prRepoState(t.project.id, t.state, REPO_A).expanded.has(7)).toBe(true);
    await click(row);
    expect(one('.pr-item[data-pr="7"]', t.body).classList.contains('open')).toBe(false);
    await click(one('[data-act="copy-url"]', t.body));
    expect(t.api.writeClipboard).toHaveBeenCalledWith('https://github.com/acme/widgets/pull/6');
    await click(one('.pr-item[data-pr="7"] [data-act="copy-url"]', t.body));
    expect(t.api.writeClipboard).toHaveBeenLastCalledWith('https://github.com/acme/widgets/pull/7');
    await click(one('.pr-item[data-pr="7"] [data-act="view"]', t.body));
    expect(t.seams.openWebPagePanel).toHaveBeenCalledWith({ url: 'https://github.com/acme/widgets/pull/7', title: '#7 Change 7' });
    await click(one('.pr-item[data-pr="7"] [data-act="window"]', t.body));
    expect(t.api.openWebWindow).toHaveBeenCalledWith('https://github.com/acme/widgets/pull/7', '#7 Change 7');
    await click(one('.pr-item[data-pr="7"] [data-act="browser"]', t.body));
    expect(t.api.openExternal).toHaveBeenCalledWith('https://github.com/acme/widgets/pull/7');
  });

  test('a row without a web address has no tools before Merge', async () => {
    const t = await open({ answers: { getPullRequests: () => Promise.resolve(listAnswer([pr(7, { url: null })])) } });
    expect(t.body.querySelector('.pr-link-tools')).toBeNull();
  });

  test('the "…" menu offers its actions; each opens its confirmation, and Reopen is offered for a closed one', async () => {
    const t = await open({
      answers: {
        getPullRequests: () => Promise.resolve(listAnswer([pr(7), pr(6, { isDraft: true })])),
        getPullRequestsPage: () => Promise.resolve(pageAnswer([pr(3, { state: 'CLOSED', closedAt: '2026-01-05T00:00:00Z' })])),
      },
    });
    const menuOf = async (number: number): Promise<Record<string, unknown>[]> => {
      await click(one(`.pr-item[data-pr="${number}"] [data-act="more"]`, t.body));
      return unchecked<Record<string, unknown>[]>(callsOf(t.seams.showContextMenu).at(-1)?.at(0));
    };
    const pick = async (items: Record<string, unknown>[], label: string): Promise<void> => {
      act(() => {
        unchecked<() => void>(items.find((item) => item.label === label)?.onClick)();
      });
      await settle();
    };
    const titles = (): string[] => all('.pr-dialog h3').map((heading) => heading.textContent);
    const items7 = await menuOf(7);
    expect(items7.map((item) => item.label)).toEqual(['Convert to draft…', 'Change base…', undefined, 'Close pull request…']);
    await pick(items7, 'Convert to draft…');
    expect(titles()).toEqual(['Convert to draft']);
    await click(one('.pr-dialog .gg-dialog-cancel'));
    await pick(items7, 'Close pull request…');
    expect(titles()).toEqual(['Close pull request']);
    await click(one('.pr-dialog .gg-dialog-cancel'));
    const items6 = await menuOf(6);
    await pick(items6, 'Ready for review…');
    expect(titles()).toEqual(['Ready for review']);
    await click(one('.pr-dialog .gg-dialog-cancel'));
    await pick(items7, 'Change base…');
    expect(t.api.getPullRequestBranches).toHaveBeenCalled();
    expect(titles()).toEqual(['Change base branch']);
    await click(one('.pr-dialog .gg-dialog-cancel'));
    await click(one('#pr-filter', t.body));
    await click(one('.pr-filter-menu input[data-key="closed"]'));
    await click(one('#pr-filter', t.body));
    const closed = await menuOf(3);
    expect(closed.map((item) => item.label)).toEqual(['Reopen pull request…']);
    await pick(closed, 'Reopen pull request…');
    expect(titles()).toEqual(['Reopen pull request']);
    expect(t.state.dialogOpen).toBe(true);
  });
});

describe('the confirmations', () => {
  const draftMenu = async (t: Mounted): Promise<void> => {
    await click(one('.pr-item[data-pr="7"] [data-act="more"]', t.body));
    const items = unchecked<{ label?: string; onClick?: () => void }[]>(callsOf(t.seams.showContextMenu).at(-1)?.at(0));
    act(() => {
      items.at(0)?.onClick?.();
    });
    await settle();
  };

  test('Confirm runs the action on GitHub, closes the dialog, says it is done and reads the list again', async () => {
    const t = await open({ answers: { ...OPEN2, runPullRequestAction: () => Promise.resolve({ ok: true, message: 'It is a draft now.' }) } });
    await draftMenu(t);
    expect(t.state.dialogOpen).toBe(true);
    await click(one('.pr-dialog .gg-dialog-primary'));
    expect(t.api.runPullRequestAction).toHaveBeenCalledWith(t.project.id, REPO_A, { remote: 'origin', number: 7, action: 'draft' });
    expect(all('.pr-dialog')).toHaveLength(0);
    expect(t.state.dialogOpen).toBe(false);
    expect(one('#pr-notice', t.body).textContent).toContain('It is a draft now.');
    expect(t.api.getPullRequests).toHaveBeenCalledTimes(2);
  });

  test('an answer without a message says Done; a refusal stays in the dialog and Cancel then reads the list again', async () => {
    const answers = [{ ok: true }, { ok: false }, { ok: false, error: 'Base branch was modified' }];
    const t = await open({ answers: { ...OPEN2, runPullRequestAction: () => Promise.resolve(answers.shift()) } });
    await draftMenu(t);
    await click(one('.pr-dialog .gg-dialog-primary'));
    expect(one('#pr-notice', t.body).textContent).toContain('Done.');
    await draftMenu(t);
    await click(one('.pr-dialog .gg-dialog-primary'));
    expect(one('.pr-dialog .gg-dialog-error').textContent).toBe('GitHub did not do it.');
    await click(one('.pr-dialog .gg-dialog-primary'));
    expect(one('.pr-dialog .gg-dialog-error').textContent).toBe('Base branch was modified');
    const reads = callsOf(t.api.getPullRequests).length;
    await click(one('.pr-dialog .gg-dialog-cancel'));
    expect(all('.pr-dialog')).toHaveLength(0);
    expect(t.state.dialogOpen).toBe(false);
    expect(t.api.getPullRequests).toHaveBeenCalledTimes(reads + 1);
  });

  test('a dialog cancelled without a refusal leaves the list alone; an unknown action or no tab drawn opens nothing', async () => {
    const t = await open({ answers: OPEN2 });
    await draftMenu(t);
    const reads = callsOf(t.api.getPullRequests).length;
    await click(one('.pr-dialog .gg-dialog-cancel'));
    expect(t.api.getPullRequests).toHaveBeenCalledTimes(reads);
    expect(prConfirmDialog({ project: t.project, state: t.state, repoPath: REPO_A, pr: pr(7) }, 'explode')).toBe(false);
    const options = { title: 'T', body: 'b', primaryLabel: 'Go', params: () => ({}) };
    expect(prOpenActionDialog({ project: { id: 'never-drawn' }, state: t.state, repoPath: REPO_A, pr: pr(7) }, options)).toBe(false);
    expect(prOpenActionDialog({ project: t.project, state: t.state, repoPath: REPO_A, pr: pr(7) }, options)).toBe(true);
    expect(one('.pr-dialog h3').textContent).toBe('T');
  });
});

describe('Merge', () => {
  const mergeParams = (t: Mounted): unknown[] | undefined => callsOf(t.api.runPullRequestAction).at(-1);

  test("the dialog asks the method and the branch; the pull request's head goes with the request", async () => {
    const t = await open({ answers: { ...OPEN2, runPullRequestAction: () => Promise.resolve({ ok: true }) } });
    await click(one('.pr-item[data-pr="7"] [data-act="merge"]', t.body));
    expect(one('.pr-dialog h3').textContent).toBe('Merge pull request #7');
    const method = instance(one('#pr-merge-method'), HTMLSelectElement);
    expect([...method.options].map((option) => option.value)).toEqual(['merge', 'squash', 'rebase']);
    expect(method.value).toBe('squash');
    expect(instance(one('#pr-merge-delete'), HTMLInputElement).checked).toBe(true);
    fireEvent.change(method, { target: { value: 'rebase' } });
    await click(one('.pr-dialog .gg-dialog-primary'));
    expect(mergeParams(t)).toEqual([t.project.id, REPO_A, { remote: 'origin', number: 7, action: 'merge', method: 'rebase', deleteBranch: true, headOid: HEAD_OID }]);
  });

  test('where a rule asks and the list knows no head, it is read, asked about and sent with the merge', async () => {
    const answers = [{ ok: false, reason: 'x', needsCommit: true }, { ok: true }];
    const t = await open({
      answers: {
        getPullRequests: () => Promise.resolve(listAnswer([pr(8, { headOid: '' })])),
        getPullRequestChecks: () => Promise.resolve({ ok: true, headOid: HEAD_OID }),
        checkAgentLanding: () => Promise.resolve(answers.shift()),
        runPullRequestAction: () => Promise.resolve({ ok: true }),
      },
    });
    await click(one('.pr-item[data-pr="8"] [data-act="merge"]', t.body));
    await click(one('.pr-dialog .gg-dialog-primary'));
    expect(mergeParams(t)?.[2]).toMatchObject({ number: 8, action: 'merge', headOid: HEAD_OID });
  });

  test('a check that cannot be made keeps the dialog open with its words, and nothing is merged', async () => {
    const t = await open({ answers: { ...OPEN2, checkAgentLanding: () => Promise.resolve({ error: 'git could not read it.' }) } });
    await click(one('.pr-item[data-pr="7"] [data-act="merge"]', t.body));
    await click(one('.pr-dialog .gg-dialog-primary'));
    expect(one('.pr-dialog').textContent).toContain('git could not read it.');
    expect(mergeParams(t)).toBeUndefined();
  });

  test('a branch of a fork is never deleted, and a head that is not a full hash is not sent', async () => {
    const t = await open({ answers: { getPullRequests: () => Promise.resolve(listAnswer([pr(8, { crossRepository: true, headOid: 'abc' })])), runPullRequestAction: () => Promise.resolve({ ok: true }) } });
    await click(one('.pr-item[data-pr="8"] [data-act="merge"]', t.body));
    expect(instance(one('#pr-merge-delete'), HTMLInputElement).disabled).toBe(true);
    await click(one('.pr-dialog .gg-dialog-primary'));
    expect(mergeParams(t)?.at(2)).toEqual({ remote: 'origin', number: 8, action: 'merge', method: 'squash', deleteBranch: false });
  });

  test('a pull request that cannot be merged opens no dialog; the repository of an unread list has no merge method', async () => {
    const t = await open({ answers: OPEN2 });
    expect(prMergeDialog(t.project, t.state, REPO_A, pr(6, { isDraft: true }))).toBe(false);
    expect(prMergeDialog(t.project, t.state, REPO_A, pr(7, { state: 'MERGED' }))).toBe(false);
    prRepoState(t.project.id, t.state, REPO_A).open = null;
    expect(prMergeDialog(t.project, t.state, REPO_A, pr(7))).toBe(false);
  });

  test("the parameters read from a dialog's fields: the method and the box; without fields, none", () => {
    const dialog = document.createElement('div');
    expect(prMergeParams(dialog, pr(7))).toEqual({ action: 'merge', method: undefined, deleteBranch: false, headOid: HEAD_OID });
    dialog.append(Object.assign(document.createElement('select'), { id: 'pr-merge-method' }), Object.assign(document.createElement('input'), { id: 'pr-merge-delete', type: 'checkbox', checked: true }));
    const select = dialog.querySelector('select');
    select?.append(new Option('Squash', 'squash'));
    expect(prMergeParams(dialog, pr(7))).toEqual({ action: 'merge', method: 'squash', deleteBranch: true, headOid: HEAD_OID });
    expect(prMergeParams(dialog, pr(7, { crossRepository: true, headOid: undefined }))).toEqual({ action: 'merge', method: 'squash', deleteBranch: false });
  });
});
