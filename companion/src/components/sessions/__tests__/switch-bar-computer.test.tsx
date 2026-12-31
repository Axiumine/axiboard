// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { createElement } from 'react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';

import { textsOf } from '@/activity/testing/press';
import { desktop, show, unmountAll } from '@/agents/testing/desktop';
import { SessionsSwitchBar } from '../SessionsSwitchBar';

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/shell/words', () => ({ ON_COMPUTER: true }));
jest.mock('@/projects/queries', () => ({ useProject: () => ({ project: { name: 'Fernwood Shop', folders: [], sessions: [{ sessionId: 'a', projectPath: '/demo/shop' }] } }) }));
jest.mock('@/projects/model', () => ({ projectSessions: (project: { sessions: object[] }) => project.sessions }));
jest.mock('@/components/SearchStopBar', () => ({ askToStop: jest.fn() }));
jest.mock('@/components/session/SessionHeader', () => ({ SegmentedControl: () => null }));
jest.mock('../ListControls', () => ({ Tool: ({ label }: { label: string }) => jest.requireActual<typeof import('react')>('react').createElement('tool', {}, label) }));

afterEach(unmountAll);

describe("the bar of a computer's sessions", () => {
  it('has no Stop for what runs, which the menu of the project has', async () => {
    desktop.state.live = { a: {} };
    const screen = await show(createElement(SessionsSwitchBar, { projectId: 'p', value: 'cards', plain: false, onChange: () => {}, trailing: createElement('more', {}, 'after') }));
    expect(textsOf(screen)).not.toContain('Stop 1 running');
    expect(screen.container.queryAll((node) => node.type === 'more')).toHaveLength(1);
  });
});
