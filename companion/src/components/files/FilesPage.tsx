// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files of a phone and of a sidebar: the files, and with one tap the plans of all the projects. Each has its own filters.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ConnectionBanner } from '@/components/ConnectionBanner';
import { PageHeader } from '@/components/page/PageHeader';
import { PlansList } from '@/components/plans/PlansList';
import { Segmented } from '@/components/Segmented';
import { SideNeeds } from '@/components/needs/SideNeeds';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { SIDE_BACKGROUND, SIDE_EDGE, SIDE_FIELD } from '@/computer/look';
import { ON_COMPUTER } from '@/shell/words';
import { request, useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { useCanOpenWindows } from '@/windows/open';
import { OpenedFiles } from './OpenedFiles';

export type FilesView = 'files' | 'plans';

/** How many of each there are, as far as it is known. */
function useCounts(): { files: number | undefined; plans: number | undefined } {
  const online = useConnection((s) => s.status.state === 'online');
  const counted = useCapability('get-sidebar-counts');
  const counts = useQuery({ queryKey: ['sidebar-counts'], queryFn: () => request('get-sidebar-counts'), enabled: online && counted, meta: { quiet: true } });
  return { files: counts.data?.openedFiles.length, plans: counts.data?.plans };
}

export function FilesPage({ view: first }: { view: FilesView }) {
  const [view, setView] = useState(first);
  const [query, setQuery] = useState('');
  const hasPlans = useCapability('get-plans');
  const counts = useCounts();
  const sidebar = useCanOpenWindows() || ON_COMPUTER;
  const shown: FilesView = hasPlans ? view : 'files';
  const named = (label: string, count: number | undefined) => (count === undefined ? label : `${label} ${count}`);
  return (
    <View style={styles.screen}>
      {ON_COMPUTER ? null : <PageHeader title="Files" />}
      <ConnectionBanner />
      {sidebar ? <SideNeeds /> : null}
      <View style={styles.controls}>
        <VoiceInput value={query} onChangeText={setQuery} placeholder="Search files and plans…" placeholderTextColor={colors.textFaint} style={styles.search} autoCorrect={false} autoCapitalize="none" clearButtonMode="while-editing" accessibilityLabel="Search files and plans" />
        {hasPlans ? (
          <Segmented
            items={[
              ['files', named('Files', counts.files)],
              ['plans', named('Plans', counts.plans)],
            ]}
            selected={shown}
            onSelect={setView}
          />
        ) : null}
      </View>
      {shown === 'files' ? <OpenedFiles query={query} /> : <PlansList query={query} />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: SIDE_BACKGROUND },
  controls: { paddingHorizontal: SIDE_EDGE, paddingTop: spacing.sm, gap: spacing.sm },
  search: { minHeight: ON_COMPUTER ? 36 : 44, color: colors.text, backgroundColor: colors.surface, borderRadius: 6, paddingHorizontal: spacing.md, fontSize: 15, ...SIDE_FIELD },
});
