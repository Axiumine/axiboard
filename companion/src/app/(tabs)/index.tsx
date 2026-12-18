// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Redirect, router, Tabs } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ComputersLoading } from '@/components/ComputersLoading';
import { ComputerSwitcher } from '@/components/ComputerSwitcher';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { HeaderButton } from '@/components/HeaderButton';
import { OverviewPage } from '@/components/sessions/OverviewPage';
import { SessionList } from '@/components/sessions/SessionList';
import { useCardsPage } from '@/components/sessions/useCardsPage';
import { SIDE_BACKGROUND } from '@/computer/look';
import { SideAction } from '@/computer/SideAction';
import { useHinge } from '@/layout/hinge';
import { useAreaWidth } from '@/layout/size';
import { ON_COMPUTER } from '@/shell/words';
import { useConnection } from '@/store/connection';

export default function SessionsScreen() {
  const loaded = useConnection((s) => s.loaded);
  const desktop = useConnection((s) => s.desktop);

  // Beside Projects, which has the switcher already.
  const hinge = useHinge();
  const width = useAreaWidth();
  const beside = !ON_COMPUTER && !!hinge && width > hinge.x + hinge.width;
  // On a computer the page of cards is the workspace (SideTabs), beside this list.
  const cards = useCardsPage() && !ON_COMPUTER;

  if (!loaded) return <ComputersLoading />;
  if (!desktop) return <Redirect href="/pair" />;

  return (
    <View style={styles.screen}>
      <Tabs.Screen
        options={{
          // Settings and the Task Manager are in the tab bar, as on the desktop's strip.
          headerRight: () => (
            <HeaderButton icon="add" label="New" variant="primary" accessibilityLabel="New session" onPress={() => router.push('/new')} />
          ),
        }}
      />
      {beside ? null : <ComputerSwitcher />}
      <ConnectionBanner />
      {ON_COMPUTER ? <SideAction label="New session" onPress={() => router.push('/new')} /> : null}
      {cards ? <OverviewPage /> : <SessionList />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: SIDE_BACKGROUND },
});
