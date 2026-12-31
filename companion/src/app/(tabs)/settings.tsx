// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Keyboard, StyleSheet, View } from 'react-native';

import { PageHeader } from '@/components/page/PageHeader';
import { TabBar } from '@/components/TabBar';
import { CatalogTab } from '@/components/settings/CatalogTab';
import { ComputerTab } from '@/components/settings/ComputerTab';
import { KnowledgeSettingsTab } from '@/components/settings/KnowledgeSettingsTab';
import { PromptImproverTab } from '@/components/settings/PromptImproverTab';
import { InstallersPage } from '@/components/installers/InstallersPage';
import { SettingsIndex, useSettingsIndexed } from '@/components/settings/SettingsIndex';
import { SettingsSearchBar, SettingsSearchResults } from '@/components/settings/SettingsSearch';
import { FoundSetting } from '@/components/settings/found';
import { settingsIndex, type IndexKey } from '@/settings/index-groups';
import { useGlobalSettings } from '@/settings/queries';
import type { SettingsEntry } from '@/settings/search';
import { settingsTabs, type PhoneSettingsTab } from '@/settings/tabs';
import { useCapability, useConnection } from '@/store/connection';
import { ON_COMPUTER } from '@/shell/words';
import { colors } from '@/theme';

/** How long the setting a search result led to stays marked. */
const FOUND_MS = 2000;

/**
 * The Settings tab, with the desktop's tabs under a fixed bar: Computer (the
 * paired computer, always first and where the page starts), then, when the
 * computer offers them, Application, Notifications, Features, CLIs, Voice, Editor, Node Knowledge
 * and Prompt Improver. A computer older than the global settings shows Computer and
 * the improver only. The tab's content scrolls under the bar. A search box
 * stays above them: while it holds something, its results take their place.
 */
export default function SettingsScreen() {
  const desktop = useConnection((s) => s.desktop);
  const global = useCapability('get-global-settings');
  const knowledge = useCapability('get-knowledge-config');
  const improver = useCapability('get-prompt-improver-settings');
  const settings = useGlobalSettings().data;
  const [selected, setSelected] = useState<IndexKey>('computer');
  const installers = useCapability('save-installer');
  const wide = useSettingsIndexed();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ id: string } | null>(null);
  // The command palette leads to a tab, or to one setting on it: `at` tells one asking from the next.
  const asked = useLocalSearchParams<{ tab?: PhoneSettingsTab; setting?: string; at?: string }>();
  const [went, setWent] = useState<string | undefined>(undefined);
  if (asked.at !== went) {
    setWent(asked.at);
    if (asked.tab) {
      setQuery('');
      setSelected(asked.tab);
      setFound(asked.setting ? { id: asked.setting } : null);
    }
  }
  const searching = !!query.trim();

  useEffect(() => {
    if (!found) return undefined;
    const timer = setTimeout(() => setFound(null), FOUND_MS);
    return () => clearTimeout(timer);
  }, [found]);

  // Android's back empties the search first, while this screen is the one in front.
  useFocusEffect(
    useCallback(() => {
      if (!searching) return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        setQuery('');
        return true;
      });
      return () => sub.remove();
    }, [searching]),
  );

  if (!desktop) return null;
  const tabs = settingsTabs({ global, knowledge, improver }, settings);
  // A tab that is gone (the computer went offline, or is older) leaves Computer, which is always there.
  const tab: PhoneSettingsTab = tabs.find((t) => t.key === selected)?.key ?? 'computer';

  const open = (entry: SettingsEntry) => {
    Keyboard.dismiss();
    setQuery('');
    setSelected(entry.tab);
    setFound({ id: entry.id });
  };
  // A tab chosen by hand has no row to go to.
  const choose = (key: IndexKey) => {
    setFound(null);
    setSelected(key);
  };

  if (wide) {
    // Installers is a page of the index only here; on a phone it opens from the Computer page.
    const onInstallers = installers && selected === 'installers';
    const active = searching ? null : onInstallers ? 'installers' : tab;
    return (
      <SettingsIndex groups={settingsIndex(tabs, installers)} active={active} onChoose={(key) => (setQuery(''), choose(key))} computer={desktop.name} search={<SettingsSearchBar value={query} onChange={setQuery} bare />}>
        {searching ? <SettingsSearchResults tabs={tabs} query={query} onPick={open} /> : <FoundSetting.Provider value={found}>{onInstallers ? <InstallersPage /> : body(tab)}</FoundSetting.Provider>}
      </SettingsIndex>
    );
  }

  return (
    <View style={styles.screen}>
      {ON_COMPUTER ? null : <PageHeader title="Settings" />}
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
    default:
      return null;
  }
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1 },
});
