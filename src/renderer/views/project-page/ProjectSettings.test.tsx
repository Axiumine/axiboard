// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings tab's tree: the name (saved on Enter or blur), the picture, the project and start folders, the Claude account,
// the attached folders and the worktree branch, the tracks, and the foot (wake, done, remove). Every save goes through
// updateProject and flashes its mark; an error is shown and nothing is kept.
import { act, fireEvent, render } from '@testing-library/react';
import { beforeEach, afterEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';

const h = vi.hoisted(() => ({
  alerts: [] as unknown[],
  call: { markHtml: vi.fn((_p: unknown, size: number) => `<span class="mark m${size}"></span>`), detachFolderFlow: vi.fn(), attachFolderAsk: vi.fn(), promptNewTrack: vi.fn() },
  shell: { folderSettingsText: vi.fn((_p: unknown, folder: { path: string }) => `text of ${folder.path}`) },
  own: { flashSaved: vi.fn(), chooseProjectIcon: vi.fn(), saveProjectIcon: vi.fn(), shortPathLabel: vi.fn((path: string) => `~${path}`) },
  more: {
    loadProjects: vi.fn(),
    fileManagerName: vi.fn(() => 'Files'),
    isProjectSnoozed: vi.fn(() => false),
    snoozeWakeDescription: vi.fn(() => 'tomorrow'),
    wakeProject: vi.fn(),
    toggleProjectDone: vi.fn(),
    removeProjectFlow: vi.fn(),
  },
  picker: vi.fn(),
}));

vi.mock('./shell-page', () => ({ call: h.call }));
vi.mock('./shell-calls', () => ({ own: h.shell }));
vi.mock('./tabs-calls', () => ({ own: h.own }));
vi.mock('./tabs-page', () => ({ more: h.more }));
vi.mock('./TrackSettingsRow', () => ({ TrackSettingsRow: ({ track }: { track: { id: string } }) => <div className="stub-track">{track.id}</div> }));
vi.mock('../../ui/overlay-target', () => ({
  alertOnTarget: (message: unknown) => {
    h.alerts.push(message);
  },
}));
vi.mock('../claude-account/ClaudeDirPicker', () => ({ openProjectAccountPicker: h.picker }));

import { claudeAccounts } from '../../state/claude-accounts';
import type { ClaudeAccount } from '../../state/claude-accounts';
import { ProjectSettings } from './ProjectSettings';
import type { ShellProject } from './shell-state';
import { must, pick, pickOf } from '../../../../testing/dom-query';
import { partly } from '../../../../testing/stand-in';

// The rows about agents are not there: the project has none (DefaultAgentSelect and LandingSettings have their tests).
const noAgents = {
  getAgentProfiles: () => Promise.resolve([]),
  getAgentDefaults: () => Promise.resolve({ project: null, tracks: {} }),
  getAgentLandingSettings: () => Promise.resolve({ rules: [] }),
  onAgentProfilesChanged: () => () => {},
};
let api: { updateProject: Mock; openPath: Mock };
const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

function makeProject(over: Record<string, unknown> = {}): ShellProject {
  return partly<ShellProject>({
    id: 'p1',
    name: 'Alpha',
    root: '/demo/alpha',
    slug: 'alpha',
    folders: [],
    tracks: [],
    status: 'active',
    defaultCwd: null,
    ...over,
  });
}

function clearAll(): void {
  for (const group of [h.call, h.shell, h.own, h.more]) for (const mock of Object.values(group)) mock.mockClear();
  h.picker.mockClear();
}

beforeEach(() => {
  clearAll();
  h.alerts = [];
  h.more.isProjectSnoozed.mockReturnValue(false);
  api = { updateProject: vi.fn().mockResolvedValue({}), openPath: vi.fn() };
  window.api = partly<typeof window.api>({ ...api, ...noAgents } as unknown as Partial<typeof window.api>);
  claudeAccounts.set([]);
});
afterEach(() => {
  Reflect.deleteProperty(window, 'api');
});

const q = (view: { container: HTMLElement }, selector: string): HTMLElement => pick(view.container, selector);

describe('name', () => {
  test('Enter blurs the field, which saves a new name, flashes the mark and reloads the projects', async () => {
    const project = makeProject();
    const view = render(<ProjectSettings project={project} />);
    const input = pickOf(view.container, '#ws-set-name', HTMLInputElement);
    expect(input.value).toBe('Alpha');
    input.focus();
    input.value = '  Beta  ';
    fireEvent.keyDown(input, { key: 'x' });
    expect(api.updateProject).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    await flush();
    expect(api.updateProject).toHaveBeenCalledWith('p1', { name: 'Beta' });
    expect(project.name).toBe('Beta');
    expect(h.own.flashSaved).toHaveBeenCalledWith(q(view, '#ws-set-name-saved'));
    expect(h.more.loadProjects).toHaveBeenCalledTimes(1);
  });

  test('an empty name puts the old one back; the same name does nothing', async () => {
    const project = makeProject();
    const view = render(<ProjectSettings project={project} />);
    const input = pickOf(view.container, '#ws-set-name', HTMLInputElement);
    input.value = '   ';
    fireEvent.blur(input);
    await flush();
    expect(input.value).toBe('Alpha');
    input.value = 'Alpha';
    fireEvent.blur(input);
    await flush();
    expect(api.updateProject).not.toHaveBeenCalled();
  });

  test('an error is shown and the old name is put back', async () => {
    api.updateProject.mockResolvedValue({ error: 'Name taken.' });
    const project = makeProject();
    const view = render(<ProjectSettings project={project} />);
    const input = pickOf(view.container, '#ws-set-name', HTMLInputElement);
    input.value = 'Beta';
    fireEvent.blur(input);
    await flush();
    expect(h.alerts).toEqual(['Name taken.']);
    expect(input.value).toBe('Alpha');
    expect(project.name).toBe('Alpha');
    expect(h.own.flashSaved).not.toHaveBeenCalled();
  });
});

describe('icon, folder and start folder', () => {
  test('without a picture: Choose image, no Remove; the project folder opens in the file manager', () => {
    const project = makeProject();
    const view = render(<ProjectSettings project={project} />);
    expect(q(view, '#ws-set-icon').textContent).toBe('Choose image…');
    expect(view.container.querySelector('#ws-set-icon-remove')).toBeNull();
    fireEvent.click(q(view, '#ws-set-icon'));
    expect(h.own.chooseProjectIcon).toHaveBeenCalledWith(project);
    expect(view.container.querySelector('.ws-path--clip')?.textContent).toBe('~/demo/alpha');
    expect(q(view, '#ws-set-open').title).toBe('Open in Files');
    fireEvent.click(q(view, '#ws-set-open'));
    expect(api.openPath).toHaveBeenCalledWith('/demo/alpha');
  });

  test('with a picture: Change image, and Remove goes back to the initials', () => {
    const project = makeProject({ iconUrl: 'file:///icon.png' });
    const view = render(<ProjectSettings project={project} />);
    expect(q(view, '#ws-set-icon').textContent).toBe('Change image…');
    fireEvent.click(q(view, '#ws-set-icon-remove'));
    expect(h.own.saveProjectIcon).toHaveBeenCalledWith(project, null);
  });

  test('the start folder saves the choice and reloads; an error is shown instead', async () => {
    const project = makeProject({ folders: [{ path: '/demo/beta', mode: 'direct' }] });
    const view = render(<ProjectSettings project={project} />);
    const select = pickOf(view.container, '#ws-set-cwd select', HTMLSelectElement);
    expect(must(select.options.item(0)).textContent).toBe('Project folder (alpha)');
    fireEvent.change(select, { target: { value: '/demo/beta' } });
    await flush();
    expect(api.updateProject).toHaveBeenCalledWith('p1', { defaultCwd: '/demo/beta' });
    expect(h.more.loadProjects).toHaveBeenCalledTimes(1);
    api.updateProject.mockResolvedValue({ error: 'No such folder.' });
    fireEvent.change(select, { target: { value: '' } });
    await flush();
    expect(api.updateProject).toHaveBeenLastCalledWith('p1', { defaultCwd: null });
    expect(h.alerts).toEqual(['No such folder.']);
    expect(h.more.loadProjects).toHaveBeenCalledTimes(1);
  });
});

describe('Claude account', () => {
  test('automatic without a choice; a known account by its label; an unknown one by its folder; Change opens the picker', () => {
    const project = makeProject();
    const view = render(<ProjectSettings project={project} />);
    const row = (): HTMLElement => q(view, '#ws-set-claude-account span');
    expect(row().textContent).toBe('Automatic');
    expect(row().title).toBe('local.sh or the shell decide');
    fireEvent.click(q(view, '#ws-set-claude-account button'));
    expect(h.picker).toHaveBeenCalledWith(project);
    claudeAccounts.set([partly<ClaudeAccount>({ id: '/demo/.claude-work', label: '~/.claude-work' })]);
    view.rerender(<ProjectSettings project={makeProject({ claudeConfigDir: '/demo/.claude-work' })} />);
    expect(row().textContent).toBe('~/.claude-work');
    expect(row().className).toBe('mono ws-path ws-path--clip');
    view.rerender(<ProjectSettings project={makeProject({ claudeConfigDir: '/demo/.claude-other' })} />);
    expect(row().textContent).toBe('/demo/.claude-other');
  });
});

describe('folders, branch and tracks', () => {
  test('no folder, no track: the empty lines; attach and new track call the page', () => {
    const project = makeProject();
    const view = render(<ProjectSettings project={project} />);
    expect(q(view, '#ws-set-folders').textContent).toContain('None attached.');
    expect(q(view, '#ws-set-tracks').textContent).toContain('No tracks.');
    fireEvent.click(q(view, '#ws-set-attach'));
    expect(h.call.attachFolderAsk).toHaveBeenCalledWith(project);
    fireEvent.click(q(view, '#ws-set-new-track'));
    expect(h.call.promptNewTrack).toHaveBeenCalledWith(project);
  });

  test('a project that has no folder or track list yet draws the empty lines', () => {
    const view = render(<ProjectSettings project={makeProject({ folders: undefined, tracks: undefined })} />);
    expect(q(view, '#ws-set-folders').textContent).toContain('None attached.');
    expect(q(view, '#ws-set-tracks').textContent).toContain('No tracks.');
  });

  test('a folder row per folder: worktree or not, open and detach', () => {
    const project = makeProject({
      folders: [
        { path: '/demo/beta', mode: 'direct' },
        { path: '/demo/gamma', mode: 'worktree', branch: 'feat' },
      ],
      tracks: [{ id: 't1' }, { id: 't2' }],
    });
    const view = render(<ProjectSettings project={project} />);
    const rows = [...view.container.querySelectorAll<HTMLElement>('.ws-frow')];
    expect(rows.map((row) => row.dataset.path)).toEqual(['/demo/beta', '/demo/gamma']);
    expect(pick(must(rows.at(0)), '.ws-frow-icon').className).not.toContain('is-worktree');
    expect(pick(must(rows.at(1)), '.ws-frow-icon').className).toContain('is-worktree');
    expect(must(rows.at(1)).querySelector('.ws-frow-name')?.textContent).toBe('gamma');
    expect(must(rows.at(1)).querySelector('.ws-frow-detail')?.textContent).toBe('text of /demo/gamma');
    fireEvent.click(pick(must(rows.at(1)), '.ws-item-open'));
    expect(api.openPath).toHaveBeenCalledWith('/demo/gamma');
    fireEvent.click(pick(must(rows.at(0)), '.ws-item-x'));
    expect(h.call.detachFolderFlow).toHaveBeenCalledWith(project, must(project.folders?.at(0)));
    expect([...view.container.querySelectorAll('.stub-track')].map((node) => node.textContent)).toEqual(['t1', 't2']);
  });

  test('the branch: Enter saves a new name; an unchanged row saves nothing; the project slug is the placeholder', async () => {
    const project = makeProject({ branchName: 'main' });
    const view = render(<ProjectSettings project={project} />);
    const input = pickOf(view.container, '#ws-set-branch', HTMLInputElement);
    expect(input.value).toBe('main');
    expect(input.placeholder).toBe('alpha');
    fireEvent.blur(input);
    await flush();
    expect(api.updateProject).not.toHaveBeenCalled();
    input.focus();
    input.value = ' release ';
    fireEvent.keyDown(input, { key: 'x' });
    fireEvent.keyDown(input, { key: 'Enter' });
    await flush();
    expect(api.updateProject).toHaveBeenCalledWith('p1', { sharedBranch: true, branchName: 'release' });
    expect(project).toMatchObject({ sharedBranch: true, branchName: 'release' });
    expect(h.own.flashSaved).toHaveBeenCalledWith(q(view, '#ws-set-branch-saved'));
    expect(h.more.loadProjects).toHaveBeenCalledTimes(1);
  });

  test('the switch: off hides the name field and says each worktree names its own; it saves at once; an error is shown', async () => {
    const project = makeProject();
    const view = render(<ProjectSettings project={project} />);
    expect(q(view, '#ws-set-branch-help').textContent).toBe('Every new worktree checks out this branch.');
    expect(q(view, '#ws-set-branch').style.display).toBe('');
    api.updateProject.mockResolvedValueOnce({ error: 'Not now.' });
    fireEvent.click(q(view, '#ws-set-shared'));
    await flush();
    expect(api.updateProject).toHaveBeenCalledWith('p1', { sharedBranch: false, branchName: '' });
    expect(h.alerts).toEqual(['Not now.']);
    expect(project.sharedBranch).toBeUndefined();
    expect(q(view, '#ws-set-branch-help').textContent).toBe('Each worktree names its own branch when you attach it.');
    expect(q(view, '#ws-set-branch').style.display).toBe('none');
    // Back to what the row was drawn with: nothing to save.
    fireEvent.click(q(view, '#ws-set-shared'));
    await flush();
    expect(api.updateProject).toHaveBeenCalledTimes(1);
    // Off again, and this time the save goes through.
    fireEvent.click(q(view, '#ws-set-shared'));
    await flush();
    expect(api.updateProject).toHaveBeenCalledTimes(2);
    expect(project.sharedBranch).toBe(false);
    expect(h.own.flashSaved).toHaveBeenCalledWith(q(view, '#ws-set-branch-saved'));
  });

  test('a project that opted out of the shared branch starts with the switch off; no slug means no placeholder', () => {
    const project = makeProject({ sharedBranch: false, slug: undefined });
    const view = render(<ProjectSettings project={project} />);
    expect(pickOf(view.container, '#ws-set-shared', HTMLInputElement).checked).toBe(false);
    expect(pickOf(view.container, '#ws-set-branch', HTMLInputElement).placeholder).toBe('');
  });
});

describe('foot', () => {
  test('an active project: Mark as done and Remove; no Wake', () => {
    const project = makeProject();
    const view = render(<ProjectSettings project={project} />);
    expect(view.container.querySelector('#ws-set-wake')).toBeNull();
    expect(q(view, '#ws-set-status').textContent).toBe('Mark as done');
    fireEvent.click(q(view, '#ws-set-status'));
    expect(h.more.toggleProjectDone).toHaveBeenCalledWith(project);
    fireEvent.click(q(view, '#ws-set-remove'));
    expect(h.more.removeProjectFlow).toHaveBeenCalledWith(project);
  });

  test('a snoozed, finished project: Wake now with when it wakes, and Reopen project', () => {
    h.more.isProjectSnoozed.mockReturnValue(true);
    const project = makeProject({ status: 'done', snoozedUntil: 1234 });
    const view = render(<ProjectSettings project={project} />);
    expect(q(view, '#ws-set-wake').title).toBe('Wakes tomorrow');
    expect(h.more.snoozeWakeDescription).toHaveBeenCalledWith(1234);
    expect(q(view, '#ws-set-status').textContent).toBe('Reopen project');
    fireEvent.click(q(view, '#ws-set-wake'));
    expect(h.more.wakeProject).toHaveBeenCalledWith(project);
  });

  test('a project said to be snoozed with no wake time asks for the description of none', () => {
    h.more.isProjectSnoozed.mockReturnValue(true);
    render(<ProjectSettings project={makeProject({ status: 'done' })} />);
    expect(h.more.snoozeWakeDescription).toHaveBeenCalledWith('');
  });
});

describe('the default agent of the project', () => {
  test('is a row while an agent can start a session', async () => {
    Object.assign(window.api, {
      getAgentProfiles: () => Promise.resolve([{ id: 'a1', name: 'Reviewer', status: 'active', approved: true }]),
      getAgentDefaults: () => Promise.resolve({ project: 'a1', tracks: {} }),
    });
    const view = render(<ProjectSettings project={makeProject()} />);
    await flush();
    expect(view.container.textContent).toContain('Default agent');
    expect(view.container.textContent).toContain('Reviewer');
  });
});
