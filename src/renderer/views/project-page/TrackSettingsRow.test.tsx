// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// TrackSettingsRow.tsx: a track's row in the Settings tab: its name, its folder, its CLI, its status and its delete button.
import { act, fireEvent, render } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { first, instance, must } from '../../../../testing/must';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return { call: spyBag('trackColors'), more: spyBag('deleteTrackFlow', 'loadProjects', 'toggleTrackDone') };
});
const mocks = vi.hoisted(() => ({ alert: vi.fn() }));

vi.mock('./shell-page', () => ({ call: bags.call }));
vi.mock('./tabs-page', () => ({ more: bags.more }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: mocks.alert }));
vi.mock('../../theme/react', () => ({ usePainter: () => ({ style: (style: object) => style }) }));
vi.mock('../projects/helpers', () => ({ pathBasename: (path: string) => path.split('/').pop() ?? '' }));
vi.mock('./CwdField', () => ({
  CwdField: (props: { className: string; current?: string; firstOptionLabel: string; extraOptions: unknown[]; onChange: (cwd: string) => void }) => (
    <button
      type="button"
      className="cwd-stub"
      data-current={props.current}
      data-first={props.firstOptionLabel}
      data-extra={JSON.stringify(props.extraOptions)}
      onClick={() => {
        props.onChange('/new/cwd');
      }}
    />
  ),
}));

import { TrackSettingsRow, buildTrackSettingsRow } from './TrackSettingsRow';
import type { ShellProject, ShellTrack } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const { call, more } = bags;
const api = { getHarnesses: vi.fn(), updateTrack: vi.fn(), getAgentProfiles: vi.fn(), getAgentDefaults: vi.fn(), setAgentDefault: vi.fn(), onAgentProfilesChanged: vi.fn() };
const harnesses = [
  { id: 'claude', label: 'Claude', enabled: true },
  { id: 'codex', label: 'Codex', enabled: false },
  { id: 'opencode', label: 'OpenCode', enabled: true },
];
let project: ShellProject;
let track: ShellTrack;

const settle = (): Promise<void> =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
const draw = async (): Promise<HTMLElement> => {
  const { container } = render(<TrackSettingsRow project={project} track={track} />);
  await settle();
  return container;
};
const select = (container: HTMLElement): HTMLSelectElement => instance(first(container, '.ws-trow-cli'), HTMLSelectElement);

beforeEach(() => {
  vi.resetAllMocks();
  window.api = partly<typeof window.api>(api);
  project = partly<ShellProject>({ id: 'p1', root: '/demo/p' });
  track = partly<ShellTrack>({ id: 't1', name: 'Alpha', status: 'open' });
  call.trackColors.mockReturnValue({ fg: 'rgb(1, 2, 3)', bg: 'pink' });
  api.getHarnesses.mockResolvedValue(harnesses);
  api.updateTrack.mockResolvedValue({});
  api.getAgentProfiles.mockResolvedValue([]);
  api.getAgentDefaults.mockResolvedValue({ project: null, tracks: {} });
  api.onAgentProfilesChanged.mockReturnValue(() => {});
});

describe('the row', () => {
  test('has its name, its folder field, the enabled CLIs and the buttons', async () => {
    const container = await draw();
    expect(first(container, '.ws-trow').className).toBe('ws-item ws-trow');
    expect(instance(first(container, '.ws-trow-name'), HTMLInputElement).value).toBe('Alpha');
    expect(first(container, '.ws-trow-dot').style.background).toBe('rgb(1, 2, 3)');
    expect(call.trackColors).toHaveBeenCalledWith(project, track);
    expect([...select(container).options].map((option) => option.textContent)).toEqual(['Ask each time', 'Claude', 'OpenCode']);
    expect(select(container).value).toBe('');
    expect(first(container, '.ws-trow-status').textContent).toBe('Done');
    expect(first(container, '.cwd-stub').dataset.first).toBe('Project default (p)');
    expect(first(container, '.cwd-stub').dataset.extra).toBe('[]');
    expect(api.getHarnesses).toHaveBeenCalledTimes(1);
  });

  test('a done track is marked, and offers to reopen', async () => {
    track = { ...track, status: 'done' };
    const container = await draw();
    expect(first(container, '.ws-trow').className).toBe('ws-item ws-trow done');
    expect(first(container, '.ws-trow-status').textContent).toBe('Reopen');
  });

  test('a project with a default folder offers its own folder too, and names the default', async () => {
    project = { ...project, defaultCwd: '/demo/p/work' };
    track = { ...track, cwd: '/demo/p/work/x' };
    const container = await draw();
    expect(first(container, '.cwd-stub').dataset.first).toBe('Project default (work)');
    expect(JSON.parse(first(container, '.cwd-stub').dataset.extra ?? '')).toEqual([{ value: '/demo/p', label: 'Project folder (p)' }]);
    expect(first(container, '.cwd-stub').dataset.current).toBe('/demo/p/work/x');
  });

  test('keeps the CLI of the track, even when it is not one of the enabled ones', async () => {
    track = { ...track, cli: 'codex' };
    const container = await draw();
    expect(select(container).value).toBe('codex');
    expect([...select(container).options].map((option) => option.value)).toEqual(['', 'claude', 'opencode', 'codex']);
    track = { ...track, cli: 'claude' };
    expect(select(await draw()).value).toBe('claude');
  });

  test('has the CLIs of main only once the page is still there, and an empty list when main has none', async () => {
    api.getHarnesses.mockResolvedValue(null);
    const container = await draw();
    expect([...select(container).options].map((option) => option.value)).toEqual(['']);
    api.getHarnesses.mockRejectedValue(new Error('offline'));
    await draw();
    const { unmount } = render(<TrackSettingsRow project={project} track={track} />);
    unmount();
    await settle();
    expect(api.getHarnesses).toHaveBeenCalledTimes(3);
  });
});

describe('the changes of a row', () => {
  test('the name is saved when the user presses Enter, and the project is loaded again', async () => {
    const container = await draw();
    const input = instance(first(container, '.ws-trow-name'), HTMLInputElement);
    input.focus();
    input.value = '  Beta  ';
    fireEvent.keyDown(input, { key: 'x' });
    expect(api.updateTrack).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    await settle();
    expect(api.updateTrack).toHaveBeenCalledWith('t1', { name: 'Beta' });
    expect(more.loadProjects).toHaveBeenCalledTimes(1);
  });

  test('an empty or unchanged name goes back to the old one and saves nothing', async () => {
    const container = await draw();
    const input = instance(first(container, '.ws-trow-name'), HTMLInputElement);
    input.value = '   ';
    fireEvent.blur(input);
    expect(input.value).toBe('Alpha');
    fireEvent.blur(input);
    await settle();
    expect(api.updateTrack).not.toHaveBeenCalled();
  });

  test('a change main refuses is reported, and the project is not loaded again', async () => {
    api.updateTrack.mockResolvedValue({ error: 'name taken' });
    const container = await draw();
    const input = instance(first(container, '.ws-trow-name'), HTMLInputElement);
    input.value = 'Beta';
    fireEvent.blur(input);
    await settle();
    expect(mocks.alert).toHaveBeenCalledWith('name taken');
    expect(more.loadProjects).not.toHaveBeenCalled();
  });

  test('a new folder is saved', async () => {
    const container = await draw();
    act(() => {
      first(container, '.cwd-stub').click();
    });
    await settle();
    expect(api.updateTrack).toHaveBeenCalledWith('t1', { cwd: '/new/cwd' });
  });

  test('a new CLI is saved, and "Ask each time" saves none', async () => {
    const container = await draw();
    fireEvent.change(select(container), { target: { value: 'opencode' } });
    await settle();
    expect(api.updateTrack).toHaveBeenLastCalledWith('t1', { cli: 'opencode' });
    expect(select(container).value).toBe('opencode');
    fireEvent.change(select(container), { target: { value: '' } });
    await settle();
    expect(api.updateTrack).toHaveBeenLastCalledWith('t1', { cli: null });
  });

  test('the status button finishes or reopens the track through the page, saving what the page asks', async () => {
    api.updateTrack.mockResolvedValueOnce({}).mockResolvedValueOnce({ error: 'no' });
    const container = await draw();
    const toggled: Array<[ShellProject, ShellTrack, (fields: object) => Promise<boolean>]> = [];
    more.toggleTrackDone.mockImplementation((shown: ShellProject, shownOf: ShellTrack, save: (fields: object) => Promise<boolean>) => {
      toggled.push([shown, shownOf, save]);
    });
    act(() => {
      first(container, '.ws-trow-status').click();
    });
    const [shownProject, shownTrack, patch] = must(toggled[0]);
    expect([shownProject, shownTrack]).toEqual([project, track]);
    expect(await patch({ status: 'done' })).toBe(true);
    expect(api.updateTrack).toHaveBeenCalledWith('t1', { status: 'done' });
    expect(await patch({ status: 'open' })).toBe(false);
  });

  test('the delete button deletes the track through the page', async () => {
    const container = await draw();
    act(() => {
      first(container, '.ws-trow-delete').click();
    });
    expect(more.deleteTrackFlow).toHaveBeenCalledWith(project, track);
  });
});

describe('buildTrackSettingsRow', () => {
  test('is the row as an element of its own', async () => {
    const row = buildTrackSettingsRow(project, track);
    await settle();
    expect(row.className).toBe('ws-item ws-trow');
    expect(row.querySelector('.ws-trow-name')).not.toBeNull();
    expect(row.querySelectorAll('.ws-trow-cli option').length).toBeGreaterThan(0);
  });
});
