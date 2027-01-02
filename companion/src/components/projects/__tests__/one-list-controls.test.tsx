// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';

import { pressLabel, textsOf } from '@/activity/testing/press';
import { desktop, hook, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { useOneList } from '@/projects/one-list';
import { useViewPrefs } from '@/sessions/list-prefs';
import { useShared } from '@/sessions/shared-search';
import { PLAIN_SEARCH, textSearchOf } from '@axiboard/shared/list-search';
import { OneListControls } from '../OneListControls';

// The two rows over the one list, on a phone and on a computer.

let mockOnComputer = false;
jest.mock('@/shell/words', () => ({
  get ON_COMPUTER() {
    return mockOnComputer;
  },
}));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));
jest.mock('@/session-extras/list', () => ({ useKnowsPullRequests: () => false }));
jest.mock('@/components/Sheet', () => ({
  Sheet: ({ visible, options }: { visible: boolean; options: { label: string; onPress: () => void }[] }) => {
    const { createElement } = jest.requireActual<typeof import('react')>('react');
    return visible ? options.map(({ label, onPress }) => createElement('option', { key: label, accessibilityLabel: `option ${label}`, onPress })) : null;
  },
}));

const onQuery = jest.fn();
const onNewProject = jest.fn();
const onNewSession = jest.fn();
const controls = (over: Partial<React.ComponentProps<typeof OneListControls>> = {}) => <OneListControls query="" onQuery={onQuery} error={null} empty={3} online onNewProject={onNewProject} onNewSession={onNewSession} {...over} />;
type Screen = Awaited<ReturnType<typeof show>>;
const labels = (screen: Screen) => screen.container.queryAll((node) => typeof node.props.accessibilityLabel === 'string').map((node) => node.props.accessibilityLabel as string);
const field = (screen: Screen) => screen.container.queryAll((node) => node.props.accessibilityLabel === 'Search projects and sessions')[0]!;
const write = (screen: Screen) => act(async () => (field(screen).props.onFocus as () => void)());

beforeEach(() => {
  newDesktop();
  desktop.methods.add('find-sessions');
  mockOnComputer = false;
  useOneList.getState().choose({ view: 'projects', showsEmpty: true, titlesOnly: false });
  for (const mock of [onQuery, onNewProject, onNewSession]) mock.mockClear();
});
afterEach(unmountAll);

describe('on a phone', () => {
  it('has a word beside each icon, and switches between the three views', async () => {
    const screen = await show(controls());
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['New', 'Projects', 'Agents', 'All']));
    await pressLabel(screen, 'By agent');
    expect(useOneList.getState().view).toBe('agents');
    expect(labels(screen).filter((label) => label.startsWith('Group sessions by'))).toEqual([]);
  });

  it('says in full what a tap on the number of empty projects did', async () => {
    const screen = await show(controls());
    await pressLabel(screen, '3 projects without sessions: shown, tap to hide them');
    expect(useOneList.getState().showsEmpty).toBe(false);
    expect(textsOf(screen)).toContain('3 projects without sessions: hidden, tap to show them');
  });

  it('has no such number when every project has sessions', async () => {
    const screen = await show(controls({ empty: 0 }));
    expect(labels(screen).filter((label) => label.includes('without sessions'))).toEqual([]);
  });

  it('makes a project at once over the projects, and asks which of the two over the sessions', async () => {
    const screen = await show(controls());
    await pressLabel(screen, 'New project');
    expect(onNewProject).toHaveBeenCalledTimes(1);
    await pressLabel(screen, 'All sessions');
    await pressLabel(screen, 'New project or session');
    await pressLabel(screen, 'option New session');
    expect(onNewSession).toHaveBeenCalledTimes(1);
  });

  it('groups the view on show', async () => {
    useOneList.getState().choose({ view: 'sessions' });
    const screen = await show(controls());
    await pressLabel(
      screen,
      labels(screen).find((label) => label.startsWith('Group sessions by'))!,
    );
    await pressLabel(screen, 'option Status');
    expect(useViewPrefs.getState().all.group.by).toBe('status');
  });
});

describe('the field', () => {
  it('takes the row and shows its four buttons while it is written in', async () => {
    const screen = await show(controls());
    expect(labels(screen)).not.toContain('Use regular expression');
    await write(screen);
    expect(labels(screen)).toEqual(expect.arrayContaining(['Match case', 'Match whole word', 'Use regular expression', 'Search titles only']));
    expect(labels(screen)).not.toContain('New project');
    await pressLabel(screen, 'Use regular expression');
    await pressLabel(screen, 'Search titles only');
    const options = await hook(() => useShared('all', 'options'));
    expect(options.current[0]).toEqual({ ...textSearchOf(PLAIN_SEARCH), isRegex: true });
    expect(useOneList.getState().titlesOnly).toBe(true);
    await act(async () => options.current[1](textSearchOf(PLAIN_SEARCH)));
  });

  it('is narrow again a moment after it is left, with what is on still in sight', async () => {
    useOneList.getState().choose({ titlesOnly: true });
    const screen = await show(controls());
    await write(screen);
    await act(async () => {
      (field(screen).props.onBlur as () => void)();
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
    expect(labels(screen)).toEqual(expect.arrayContaining(['Search titles only', 'New project']));
    expect(labels(screen)).not.toContain('Match case');
  });

  it('has only the titles to choose on a computer that searches in one way', async () => {
    desktop.methods.delete('find-sessions');
    const screen = await show(controls());
    await write(screen);
    expect(labels(screen)).toContain('Search titles only');
    expect(labels(screen)).not.toContain('Match case');
  });

  it('says why a text is not searched, and clears it', async () => {
    const screen = await show(controls({ query: 'log(', error: 'Not a regular expression.' }));
    expect(textsOf(screen)).toContain('Not a regular expression.');
    await pressLabel(screen, 'Clear search');
    expect(onQuery).toHaveBeenCalledWith('');
  });
});

describe('on a computer', () => {
  it('names only the view on show, and leaves the rest to the mouse', async () => {
    mockOnComputer = true;
    const screen = await show(controls());
    expect(textsOf(screen)).toContain('By project');
    expect(textsOf(screen)).not.toContain('New');
    expect(textsOf(screen)).not.toContain('All sessions');
    expect(labels(screen)).toEqual(expect.arrayContaining(['By project', 'By agent', 'All sessions']));
  });
});

describe('the session map', () => {
  it('has a button before New project, with a computer that has it', async () => {
    expect(labels(await show(controls()))).not.toContain('Session map');
    await unmountAll();
    desktop.methods.add('get-session-map');
    const screen = await show(controls());
    const names = labels(screen);
    expect(names.indexOf('Session map')).toBeLessThan(names.indexOf('New project'));
    expect(textsOf(screen)).toContain('Map');
    await pressLabel(screen, 'Session map');
    expect(mockPush).toHaveBeenCalledWith('/session-map');
  });

  it('has no word under its icon on a computer', async () => {
    mockOnComputer = true;
    desktop.methods.add('get-session-map');
    const screen = await show(controls({ online: false }));
    expect(textsOf(screen)).not.toContain('Map');
    expect(await pressLabel(screen, 'Session map')).toBe(false);
  });
});
