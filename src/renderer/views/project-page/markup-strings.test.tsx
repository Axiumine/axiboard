// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// markup-strings.ts: the page's pieces that are still markup strings: the folder chip, the tab with the button that opens it in a
// window of its own, and the header of a project window.
import { beforeEach, describe, expect, test, vi } from 'vitest';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return { call: spyBag('markHtml', 'stateDot'), maybe: spyBag('repoWebLinkHtml') };
});
const mocks = vi.hoisted(() => ({ branch: vi.fn(), model: vi.fn() }));

vi.mock('./shell-page', () => ({ call: bags.call, maybe: bags.maybe }));
vi.mock('./folder-git', () => ({ folderBranch: mocks.branch }));
vi.mock('./ProjectWindowHeader', () => ({ windowHeaderModel: mocks.model }));
vi.mock('./project-window', () => ({
  PROJECT_WINDOW_TAB_LABELS: { overview: 'Overview', plan: 'Plan' },
  PROJECT_WINDOW_TAB_ORDER: ['overview', 'plan'],
}));
vi.mock('../projects/helpers', () => ({ pathBasename: (path: string) => path.split('/').pop() ?? '' }));

import { folderChipHtml, folderChipLabelHtml, projectWindowHeaderHtml, tabWithWindow } from './markup-strings';
import type { ShellFolder, ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const { call, maybe } = bags;
const project = partly<ShellProject>({ id: 'p1', name: 'Al<pha>' });
const folder = (path: string, mode?: string): ShellFolder => (mode === undefined ? { path } : { path, mode });
const parse = (html: string): HTMLElement => new DOMParser().parseFromString(html, 'text/html').body;

beforeEach(() => {
  vi.resetAllMocks();
});

describe('folderChipLabelHtml', () => {
  test('is the name of the folder, with its branch in bold when it has one', () => {
    mocks.branch.mockReturnValue('feat<1>');
    const body = parse(folderChipLabelHtml(project, folder('/demo/a&b')));
    expect(body.querySelector('.ws-chip-name')?.textContent).toBe('a&b');
    expect(body.querySelector('.ws-chip-branch')?.textContent).toBe('feat<1>');
    expect(mocks.branch).toHaveBeenCalledWith(project, folder('/demo/a&b'));
  });

  test('is the name alone for a folder with no branch', () => {
    mocks.branch.mockReturnValue('');
    const body = parse(folderChipLabelHtml(project, folder('/demo/a')));
    expect(body.querySelector('.ws-chip-branch')).toBeNull();
    expect(body.textContent).toBe('a');
  });
});

describe('folderChipHtml', () => {
  test('a folder has its path, its link to the repository and a button to detach it', () => {
    maybe.repoWebLinkHtml.mockReturnValue('<a class="repo-link">web</a>');
    const chip = parse(folderChipHtml(project, folder('/demo/a&b'))).querySelector<HTMLElement>('.ws-chip');
    expect(chip?.dataset.path).toBe('/demo/a&b');
    expect(chip?.title).toBe('/demo/a&b');
    expect(chip?.classList.contains('ws-chip--worktree')).toBe(false);
    expect(chip?.querySelector('.repo-link')?.textContent).toBe('web');
    expect(chip?.querySelector('.ws-chip-x')?.getAttribute('aria-label')).toBe('Detach a&b');
    expect(maybe.repoWebLinkHtml).toHaveBeenCalledWith('/demo/a&b');
  });

  test('a worktree has its own class, and a page without the repository link has no link', () => {
    Reflect.set(maybe, 'repoWebLinkHtml', undefined);
    const chip = parse(folderChipHtml(project, folder('/demo/wt', 'worktree'))).querySelector('.ws-chip');
    expect(chip?.classList.contains('ws-chip--worktree')).toBe(true);
    expect(chip?.querySelector('.repo-link')).toBeNull();
    Reflect.deleteProperty(maybe, 'repoWebLinkHtml');
  });
});

describe('tabWithWindow', () => {
  test('puts the button that opens the tab in a window of its own beside the tab', () => {
    const group = parse(tabWithWindow('plan', '<button class="tab">Plan</button>')).querySelector('.ws-tab-group');
    expect(group?.querySelector('.tab')?.textContent).toBe('Plan');
    const open = group?.querySelector<HTMLElement>('.ws-tab-window');
    expect(open?.dataset.windowTab).toBe('plan');
    expect(open?.title).toBe('Open Plan in a window of its own');
  });
});

describe('quotes in an attribute', () => {
  test('a path or a name with quotes stays inside its attribute: the folder chip and the header of a window', () => {
    maybe.repoWebLinkHtml.mockReturnValue('');
    const chip = parse(folderChipHtml(project, folder('/demo/say "hi"/it\'s'))).querySelector<HTMLElement>('.ws-chip');
    expect(chip?.dataset.path).toBe('/demo/say "hi"/it\'s');
    expect(chip?.title).toBe('/demo/say "hi"/it\'s');
    expect(chip?.querySelector('.ws-chip-x')?.getAttribute('aria-label')).toBe("Detach it's");
    expect(chip?.querySelectorAll('[onmouseover]').length).toBe(0);
    mocks.model.mockReturnValue({ label: 'Overview', tabs: true, state: null });
    call.markHtml.mockReturnValue('');
    const quoted = partly<ShellProject>({ id: 'p2', name: 'x" onmouseover="alert(1)' });
    const body = parse(projectWindowHeaderHtml(quoted, 'plan'));
    expect(body.querySelector('.ws-title')?.getAttribute('title')).toBe('x" onmouseover="alert(1)');
    expect(body.querySelector('.ws-title')?.hasAttribute('onmouseover')).toBe(false);
    expect(body.querySelector('nav')?.getAttribute('aria-label')).toBe('Tabs of x" onmouseover="alert(1)');
    expect(body.querySelector('nav')?.hasAttribute('onmouseover')).toBe(false);
  });
});

describe('projectWindowHeaderHtml', () => {
  test('a window of tabs shows the strip, with the tab that is open marked, and the state of the project', () => {
    mocks.model.mockReturnValue({ label: 'Overview', tabs: true, state: 'working' });
    call.markHtml.mockReturnValue('<i class="mark"></i>');
    call.stateDot.mockReturnValue('<i class="dot"></i>');
    const body = parse(projectWindowHeaderHtml(project, 'plan'));
    expect(body.querySelector('.ws-title')?.textContent).toBe('Al<pha>');
    // The name is cut short with an ellipsis when the line is narrow: the whole of it is the title.
    expect(body.querySelector('.ws-title')?.getAttribute('title')).toBe('Al<pha>');
    expect(body.querySelector('.mark')).not.toBeNull();
    expect(body.querySelector('.ws-title-status .dot')).not.toBeNull();
    expect(call.stateDot).toHaveBeenCalledWith('working', 'proj-dot--lg');
    expect(call.markHtml).toHaveBeenCalledWith(project, 26);
    const buttons = [...body.querySelectorAll<HTMLElement>('.ws-window-tab-btn')];
    expect(buttons.map((button) => button.textContent)).toEqual(['Overview', 'Plan']);
    expect(buttons.map((button) => button.classList.contains('active'))).toEqual([false, true]);
    expect(buttons[1]?.getAttribute('aria-current')).toBe('page');
    expect(buttons[0]?.hasAttribute('aria-current')).toBe(false);
    expect(body.querySelector('.ws-window-tab')).toBeNull();
    expect(body.querySelector('nav')?.getAttribute('aria-label')).toBe('Tabs of Al<pha>');
  });

  test('a window of one view names the view and has no strip, nor a state dot when the project has none', () => {
    mocks.model.mockReturnValue({ label: 'Note', tabs: false, state: '' });
    call.markHtml.mockReturnValue('');
    const body = parse(projectWindowHeaderHtml(project, 'note'));
    expect(body.querySelector('.ws-window-tab')?.textContent).toBe('Note');
    expect(body.querySelector('nav')).toBeNull();
    expect(body.querySelector('.ws-title-status')?.textContent).toBe('');
    expect(call.stateDot).not.toHaveBeenCalled();
    expect(body.querySelector('#tool-window-pin')).not.toBeNull();
  });
});
