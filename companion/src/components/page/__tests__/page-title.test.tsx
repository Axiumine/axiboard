// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, describe, expect, it, jest } from '@jest/globals';

import { show, unmountAll } from '@/agents/testing/desktop';
import { PageHeader } from '@/components/page/PageHeader';

// The name of a page beside its buttons: a low window puts one more in the header of Projects.

jest.mock('expo-router', () => ({ router: { push: () => {} } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/notifications/queries', () => ({ useHasNotifications: () => false, useNotificationCounts: () => undefined }));
jest.mock('@/palette/store', () => ({ showPalette: () => {} }));
jest.mock('@/settings/queries', () => ({ useGlobalSettings: () => ({}) }));
jest.mock('../ComputerLine', () => ({ ComputerLine: () => null }));

afterEach(unmountAll);

describe('the title of a page', () => {
  it('gets smaller rather than being cut where its buttons leave it little room', async () => {
    const screen = await show(<PageHeader title="Projects" />);
    const [title] = screen.container.queryAll((node) => node.type === 'Text' && node.children.join('') === 'Projects');
    expect([title!.props.adjustsFontSizeToFit, title!.props.minimumFontScale]).toEqual([true, 0.7]);
  });
});
