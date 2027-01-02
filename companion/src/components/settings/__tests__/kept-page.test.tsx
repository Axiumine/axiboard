// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';

import { desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import SettingsScreen from '@/app/(tabs)/settings';

// A change of Android's display size draws the screens anew: the page of the Settings that was open comes back.

/** What the command palette asked of the route. */
let mockAsked: { tab?: string; at?: string } = {};
jest.mock('expo-router', () => ({ router: { push: () => {} }, useFocusEffect: () => {}, useLocalSearchParams: () => mockAsked }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/settings/queries', () => ({ useGlobalSettings: () => ({ data: undefined }) }));
jest.mock('@/components/page/PageHeader', () => ({ PageHeader: () => null }));
jest.mock('@/components/TabBar', () => ({ TabBar: () => null }));
jest.mock('@/components/settings/CatalogTab', () => ({ CatalogTab: () => null }));
jest.mock('@/components/settings/ComputerTab', () => ({ ComputerTab: () => null }));
jest.mock('@/components/settings/KnowledgeSettingsTab', () => ({ KnowledgeSettingsTab: () => null }));
jest.mock('@/components/settings/PromptImproverTab', () => ({ PromptImproverTab: () => null }));
jest.mock('@/components/settings/ShortcutsTab', () => ({ ShortcutsTab: () => null }));
jest.mock('@/components/agents/squads/AgentsSquadsPage', () => ({ AgentsSquadsPage: () => null }));
jest.mock('@/components/installers/InstallersPage', () => ({ InstallersPage: () => null }));
jest.mock('@/components/settings/SettingsIndex', () => ({ SettingsIndex: () => null, useSettingsIndexed: () => false }));
jest.mock('@/components/settings/SettingsSearch', () => ({ SettingsSearchBar: () => null, SettingsSearchResults: () => null }));
jest.mock('@/components/settings/SettingsList', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    SettingsList: ({ onOpen }: { onOpen: (key: string) => void }) => createElement('button', { accessibilityLabel: 'list', onPress: () => onOpen('computer') }),
    SettingsPageBar: ({ onBack }: { onBack: () => void }) => createElement('button', { accessibilityLabel: 'page', onPress: onBack }),
  };
});

type Screen = Awaited<ReturnType<typeof show>>;
const found = (screen: Screen, label: string) => screen.container.queryAll((node) => node.props.accessibilityLabel === label);
const press = (screen: Screen, label: string) => act(async () => (found(screen, label)[0]!.props.onPress as () => void)());

describe('the page of the Settings on a phone', () => {
  afterEach(unmountAll);

  it('is the one that was open when the screen is drawn anew, and the list after Back', async () => {
    newDesktop();
    desktop.methods = new Set();
    const first = await show(<SettingsScreen />);
    await press(first, 'list');
    await unmountAll();

    const again = await show(<SettingsScreen />);
    expect(found(again, 'page')).toHaveLength(1);
    await press(again, 'page');
    await unmountAll();

    expect(found(await show(<SettingsScreen />), 'list')).toHaveLength(1);
  });

  it('is not the one the palette asked for again, once left', async () => {
    newDesktop();
    desktop.methods = new Set();
    mockAsked = { tab: 'computer', at: '1' };
    const asked = await show(<SettingsScreen />);
    await press(asked, 'page');
    await unmountAll();

    expect(found(await show(<SettingsScreen />), 'list')).toHaveLength(1);
  });
});
