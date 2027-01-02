// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { textsOf } from '@/activity/testing/press';
import type { ListModel } from '@/sessions/useSessionListModel';
import { OverviewHeader } from '../OverviewHeader';

// The title of the Session Overview page beside the sidebar, and how many sessions it shows.

jest.mock('expo-router', () => ({ router: { push: () => {} } }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/windows/open', () => ({ useCanOpenWindows: () => false }));
jest.mock('@/windows/session-windows', () => ({ OPEN_ALL: 'Open all', openSessionWindows: () => {}, useShownSessions: () => ({ toOpen: [], onShown: () => {} }) }));
jest.mock('../ListControls', () => ({ FilterChips: () => null }));

const COUNT = '12 sessions · 10 running';

describe('the top of the Session Overview', () => {
  it('says how many sessions there are outside the row that scrolls, which would cut it', async () => {
    const model = { data: { ready: true }, list: { total: 12, running: 10 } } as unknown as ListModel;
    const renderer = createRoot();
    await act(async () => renderer.render(<OverviewHeader model={model} shown={[]} />));
    expect(textsOf(renderer)).toContain(COUNT);
    const scrolled = renderer.container.queryAll((node) => node.props.horizontal === true).flatMap((row) => row.queryAll((node) => node.type === 'Text'));
    expect(scrolled.map((text) => text.children.join(''))).not.toContain(COUNT);
    await act(async () => renderer.unmount());
  });
});
