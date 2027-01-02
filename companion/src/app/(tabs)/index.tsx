// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ComputersLoading } from '@/components/ComputersLoading';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { NewSessionFab } from '@/components/page/NewSessionFab';
import { PageButton, PageHeader } from '@/components/page/PageHeader';
import { OverviewPage } from '@/components/sessions/OverviewPage';
import { ON_COMPUTER } from '@/shell/words';
import { useConnection } from '@/store/connection';
import { colors } from '@/theme';
import { useCanOpenWindows } from '@/windows/open';
import { useShownSessions } from '@/windows/session-windows';

/**
 * Terminals: the live terminals. On a phone one under another, with the filters behind a button; beside a sidebar (a
 * computer, DeX, a tablet) the Session Overview page, with a toolbar of its own.
 */
export default function TerminalsScreen() {
  const loaded = useConnection((s) => s.loaded);
  const desktop = useConnection((s) => s.desktop);
  const windows = useCanOpenWindows();
  const phone = !ON_COMPUTER && !windows;
  const [filtering, setFiltering] = useState(false);
  // A terminal over the whole page: the button would be on its last lines.
  const [whole, setWhole] = useState(false);
  // As on the desktop: every open session of the list in a window of its own.
  const { onShown } = useShownSessions();
  const { top } = useSafeAreaInsets();

  if (!loaded) return <ComputersLoading />;
  if (!desktop) return <Redirect href="/pair" />;

  return (
    // Beside a sidebar no header is over the page: it keeps clear of the status bar itself.
    <View style={[styles.screen, !phone && { paddingTop: top }]}>
      {phone ? (
        <PageHeader title="Terminals">
          <PageButton icon="options-outline" label={filtering ? 'Hide filters' : 'Search and filter the terminals'} onPress={() => setFiltering(!filtering)} />
        </PageHeader>
      ) : null}
      <ConnectionBanner />
      {phone ? <OverviewPage byChips controls={filtering} onShown={onShown} onWhole={setWhole} /> : <OverviewPage beside onShown={onShown} />}
      {phone && !whole ? <NewSessionFab /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
});
