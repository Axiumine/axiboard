// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Keyboard, StyleSheet, View } from 'react-native';

import { PageHeader } from '@/components/page/PageHeader';
import { TabBar } from '@/components/TabBar';
import { CatalogTab } from '@/components/settings/CatalogTab';
import { ComputerTab } from '@/components/settings/ComputerTab';
import { KnowledgeSettingsTab } from '@/components/settings/KnowledgeSettingsTab';
import { PromptImproverTab } from '@/components/settings/PromptImproverTab';
import { AgentsSquadsPage } from '@/components/agents/squads/AgentsSquadsPage';
import { InstallersPage } from '@/components/installers/InstallersPage';
import { ShortcutsTab } from '@/components/settings/ShortcutsTab';
import { SettingsIndex, useSettingsIndexed } from '@/components/settings/SettingsIndex';
import { SettingsList, SettingsPageBar } from '@/components/settings/SettingsList';
import { SettingsSearchBar, SettingsSearchResults } from '@/components/settings/SettingsSearch';
import { FoundSetting } from '@/components/settings/found';
import { useSettingsCaps } from '@/settings/caps';
import { settingsIndex, type IndexKey, type OwnPage } from '@/settings/index-groups';
import { useGlobalSettings } from '@/settings/queries';
import type { SettingsEntry } from '@/settings/search';
import { settingsTabs, type PhoneSettingsTab } from '@/settings/tabs';
import { useCapability, useConnection } from '@/store/connection';
import { ON_COMPUTER } from '@/shell/words';
import { colors } from '@/theme';

/** How long the setting a search result led to stays marked. */
const FOUND_MS = 2000;

// The page a phone has open and the last asking of the palette it answered, kept while the screens are drawn anew
// (Android's display size, app/_layout.tsx).
const kept: { page: IndexKey | null; went?: string } = { page: null };

/**
 * The Settings tab. A phone opens on the list of the pages in groups, and each
 * opens in its place under a bar with the way back; a computer has them in an
 * index beside the page, or, in a narrow window, in the desktop's tabs. The
 * pages are Computer (the paired computer, always there), then, when the
 * computer offers them, Application, Notifications, Features, CLIs, Voice,
 * Editor, Node Knowledge, Prompt Improver, Shortcuts, Agents & Squads and Installers. A computer older than
 * the global settings shows Computer and the improver only. While the search box
 * holds something, its results take the place of what is under it.
 */
export default function SettingsScreen() {
  const desktop = useConnection((s) => s.desktop);
  const caps = useSettingsCaps();
  const settings = useGlobalSettings().data;
  // null is the list of the pages, which only a phone has.
  const [page, setPage] = useState<IndexKey | null>(ON_COMPUTER ? 'computer' : kept.page);
  const selected = page ?? 'computer';
  const onPage = !ON_COMPUTER && page !== null;
  const installers = useCapability('save-installer');
  const squads = useCapability('save-agent-squad');
  const wide = useSettingsIndexed();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ id: string } | null>(null);
  // The command palette leads to a tab, or to one setting on it: `at` tells one asking from the next.
  const asked = useLocalSearchParams<{ tab?: PhoneSettingsTab; setting?: string; at?: string }>();
  const [went, setWent] = useState<string | undefined>(ON_COMPUTER ? undefined : kept.went);
  useEffect(() => {
    Object.assign(kept, { page, went });
  }, [page, went]);
  if (asked.at !== went) {
    setWent(asked.at);
    if (asked.tab) {
      setQuery('');
      setPage(asked.tab);
      setFound(asked.setting ? { id: asked.setting } : null);
    }
  }
  const searching = !!query.trim();

  useEffect(() => {
    if (!found) return undefined;
    const timer = setTimeout(() => setFound(null), FOUND_MS);
    return () => clearTimeout(timer);
  }, [found]);

  // Android's back empties the search first, then leaves the page for the list, while this screen is the one in front.
  useFocusEffect(
    useCallback(() => {
      if (!searching && !onPage) return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (searching) setQuery('');
        else setPage(null);
        return true;
      });
      return () => sub.remove();
    }, [searching, onPage]),
  );

  if (!desktop) return null;
  const own: Readonly<Record<OwnPage, boolean>> = { installers, squads };
  const tabs = settingsTabs(caps, settings);
  // A tab that is gone (the computer went offline, or is older) leaves Computer, which is always there.
  const tab: PhoneSettingsTab = tabs.find((t) => t.key === selected)?.key ?? 'computer';

  const open = (entry: SettingsEntry) => {
    Keyboard.dismiss();
    setQuery('');
    setPage(entry.tab);
    setFound({ id: entry.id });
  };
  // A tab chosen by hand has no row to go to.
  const choose = (key: IndexKey | null) => {
    setFound(null);
    setPage(key);
  };

  if (wide) {
    const ownPage = isOwnPage(selected) && own[selected] ? selected : null;
    const active = searching ? null : (ownPage ?? tab);
    return (
      <SettingsIndex groups={settingsIndex(tabs, own)} active={active} onChoose={(key) => (setQuery(''), choose(key))} computer={desktop.name} search={<SettingsSearchBar value={query} onChange={setQuery} bare />}>
        {searching ? <SettingsSearchResults tabs={tabs} query={query} onPick={open} /> : <FoundSetting.Provider value={found}>{ownPage ? OWN_BODIES[ownPage]() : body(tab)}</FoundSetting.Provider>}
      </SettingsIndex>
    );
  }

  if (!ON_COMPUTER) {
    const groups = settingsIndex(tabs, own);
    // Some have a screen of their own; the others open in the tab, over the list.
    const openPage = (key: IndexKey) => (isOwnPage(key) ? router.push(OWN_SCREENS[key]) : choose(key));
    if (page !== null && !searching) {
      return (
        <View style={styles.screen}>
          <SettingsPageBar title={tabs.find((t) => t.key === tab)!.label} onBack={() => choose(null)} />
          <FoundSetting.Provider value={found}>
            <View style={styles.body}>{body(tab)}</View>
          </FoundSetting.Provider>
        </View>
      );
    }
    return (
      <View style={styles.screen}>
        <PageHeader title="Settings" />
        <SettingsSearchBar value={query} onChange={setQuery} />
        {searching ? <SettingsSearchResults tabs={tabs} query={query} onPick={open} /> : <SettingsList groups={groups} onOpen={openPage} />}
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <SettingsSearchBar value={query} onChange={setQuery} />
      {searching ? (
        <SettingsSearchResults tabs={tabs} query={query} onPick={open} />
      ) : (
        <>
          <TabBar tabs={tabs} active={tab} onChange={choose} />
          <FoundSetting.Provider value={found}>
            <View style={styles.body}>{body(tab)}</View>
          </FoundSetting.Provider>
        </>
      )}
    </View>
  );
}

const OWN_SCREENS = { installers: '/installers', squads: '/agents/squads' } as const;
const OWN_BODIES: Record<OwnPage, () => React.ReactNode> = { installers: () => <InstallersPage />, squads: () => <AgentsSquadsPage /> };
const isOwnPage = (key: IndexKey): key is OwnPage => key in OWN_SCREENS;

function body(tab: PhoneSettingsTab) {
  switch (tab) {
    case 'computer':
      return <ComputerTab />;
    case 'improver':
      return <PromptImproverTab />;
    case 'application':
    case 'notifications':
    case 'features':
    case 'agents':
    case 'voice':
    case 'editor':
      return <CatalogTab key={tab} tab={tab} />;
    case 'knowledge':
      return <KnowledgeSettingsTab />;
    case 'shortcuts':
      return <ShortcutsTab />;
    default:
      return null;
  }
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1 },
});
