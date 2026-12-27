// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Another remote was chosen for a repository, in any window or on a phone (follow-remotes.ts): the views of the Git tab drop
// what they read from the other one, but for a view where something is being written.
// Run: npx vitest run src/renderer/views/git-workspace/follow-remotes.test.tsx
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';
import { partly, unchecked } from '../../../../testing/stand-in';
import type { ForgeName } from '../../../../shared/src/remote/dto-overview';

const h = vi.hoisted(() => ({ view: 'changes', redraw: vi.fn<(projectId: string) => void>() }));
vi.mock('./workspace', () => ({ projectGitView: () => h.view, redrawGitWorkspace: h.redraw }));

import { actTabState, resetActionsTabState } from '../actions/tab/controller';
import { issuesDataFor, resetIssuesState } from '../gitlab/issues/model';
import { gitlabTabState, resetGitlabTabStates } from '../gitlab/model';
import { mrsController, resetMrsControllers } from '../gitlab/mrs/controller';
import { issuesTabState, resetIssuesTabState } from '../issues/model';
import { prTabState } from '../pull-requests/tab';
import { chosenRemote } from './chosen-remotes';
import { installChosenRemotes } from './follow-remotes';

type Heard = (projectId: string, service: ForgeName, path: string, remote: string) => void;
const api = { onChosenRemoteChanged: vi.fn<(callback: Heard) => () => void>(), getChosenRemotes: vi.fn() };
const REPO = '/demo';
let projects = 0;
let P = '';
/** Main says that another remote was chosen. */
const choose = (remote: string, service: ForgeName = 'github'): void => {
  must(api.onChosenRemoteChanged.mock.calls[0])[0](P, service, REPO, remote);
};

/** What each of GitHub's views holds of the repository, read from `remote`. */
function read(remote: string | null): { pulls: Map<string, unknown>; issues: Map<string, unknown>; actions: Map<string, unknown> } {
  const maps = { pulls: prTabState(P).repos, issues: issuesTabState(P).repos, actions: actTabState(P).repos };
  prTabState(P).repos.set(REPO, unchecked({ remote, drafts: new Map<number, string>(), titleEdit: null }));
  issuesTabState(P).repos.set(REPO, unchecked({ remote, page: { kind: 'list' }, details: new Map<number, object>(), draft: null }));
  actTabState(P).repos.set(REPO, unchecked({ remote }));
  return maps;
}
const kept = (maps: Record<string, Map<string, unknown>>): string[] => Object.keys(maps).filter((name) => must(maps[name]).has(REPO));

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  P = `p${++projects}`;
  h.view = 'changes';
  api.onChosenRemoteChanged.mockReturnValue(() => {});
  api.getChosenRemotes.mockResolvedValue([]);
  window.api = partly<typeof window.api>(api);
  for (const reset of [resetActionsTabState, resetIssuesState, resetGitlabTabStates, resetMrsControllers, resetIssuesTabState]) reset();
  installChosenRemotes();
});
afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'api');
});

describe('on GitHub', () => {
  test('every view drops what it read from another remote; the one on screen is drawn again', () => {
    const maps = read('origin');
    choose('fork');
    expect(chosenRemote('github', P, REPO)).toBe('fork');
    expect(kept(maps)).toEqual([]);
    expect(h.redraw).not.toHaveBeenCalled();
    for (const view of ['pulls', 'issues', 'actions']) {
      h.view = view;
      read('fork');
      choose('origin');
      expect(h.redraw).toHaveBeenLastCalledWith(P);
    }
    expect(h.redraw).toHaveBeenCalledTimes(3);
  });

  test('what was read from the chosen one already stays, and so does a repository no view holds', () => {
    h.view = 'pulls';
    choose('fork');
    const maps = read('fork');
    choose('fork');
    expect(kept(maps)).toEqual(['pulls', 'issues', 'actions']);
    expect(h.redraw).not.toHaveBeenCalled();
  });

  test('a view where something is being written stays on its remote until that is sent or closed; the others follow', () => {
    h.view = 'pulls';
    const maps = read('origin');
    const pull = must(prTabState(P).repos.get(REPO));
    pull.drafts.set('7', 'half a comment');
    choose('fork');
    expect(kept(maps)).toEqual(['pulls']);
    expect(pull.remote).toBe('origin');
    vi.advanceTimersByTime(3000);
    expect(kept(maps)).toEqual(['pulls']);
    expect(h.redraw).not.toHaveBeenCalled();
    pull.drafts.clear();
    vi.advanceTimersByTime(1000);
    expect(kept(maps)).toEqual([]);
    expect(h.redraw).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  test('a new choice takes the place of the one a view waits to follow, and its own remote chosen again ends the wait', () => {
    const maps = read('origin');
    must(issuesTabState(P).repos.get(REPO)).draft = unchecked({ title: 'A title', body: '' });
    must(issuesTabState(P).repos.get(REPO)).page = unchecked({ kind: 'new' });
    choose('fork');
    choose('mirror');
    expect(kept(maps)).toEqual(['issues']);
    expect(vi.getTimerCount()).toBe(1);
    choose('origin');
    vi.advanceTimersByTime(1000);
    expect(vi.getTimerCount()).toBe(0);
    expect(kept(maps)).toEqual(['issues']);
  });
});

describe('on GitLab', () => {
  const ready = (remote: string) => unchecked<never>({ state: 'ready', target: { remote } });
  const hold = (status: unknown, remote: string | null = null): void => {
    gitlabTabState(P).repos.set(REPO, { status: unchecked<never>(status), loading: false, remote, readAt: 1 });
  };

  test.each<[string, unknown, string | null, boolean]>([
    ['read from the usual one', ready('origin'), null, false],
    ['read from the one chosen now', ready('mirror'), null, true],
    ['chosen before', ready('origin'), 'mirror', true],
    ['whose status is not known yet', null, null, false],
    ['with nobody signed in', { state: 'signed-out', target: { remote: 'mirror' } }, null, false],
  ])('a repository %s', (_name, status, remote, isKept) => {
    h.view = 'gitlab-issues';
    hold(status, remote);
    choose('mirror', 'gitlab');
    expect(gitlabTabState(P).repos.has(REPO)).toBe(isKept);
    expect(h.redraw).toHaveBeenCalledTimes(isKept ? 0 : 1);
  });

  test.each([
    [
      'an issue',
      () => {
        const data = issuesDataFor(P, REPO);
        data.view = { kind: 'new' };
        data.draft = unchecked({ title: 'A title' });
        return () => {
          data.draft = null;
        };
      },
    ],
    [
      'a merge request',
      () => {
        const { data } = mrsController(partly({ id: P }), REPO, unchecked({ remote: 'origin', path: 'demo/shop', remotes: [] }));
        data.view = unchecked({ kind: 'new' });
        data.draft = unchecked({ title: 'A title' });
        return () => {
          data.draft = null;
        };
      },
    ],
  ])('%s being written keeps the remote it is of, whatever is chosen, until it is closed', (_name, write) => {
    hold(ready('origin'));
    const close = write();
    choose('mirror', 'gitlab');
    // The usual one is named from now on: main would use the chosen one for a view that names none.
    expect(gitlabTabState(P).repos.get(REPO)?.remote).toBe('origin');
    close();
    vi.advanceTimersByTime(1000);
    expect(gitlabTabState(P).repos.has(REPO)).toBe(false);
  });
});

test('choices that cannot be read are told to the log, and a page without these calls starts all the same', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  api.getChosenRemotes.mockRejectedValue(new Error('main is busy'));
  installChosenRemotes();
  await vi.advanceTimersByTimeAsync(0);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('chosen remotes'), expect.objectContaining({ message: 'main is busy' }));
  Reflect.deleteProperty(window, 'api');
  installChosenRemotes();
  await vi.advanceTimersByTimeAsync(0);
  expect(warn).toHaveBeenCalledTimes(1);
  warn.mockRestore();
});
