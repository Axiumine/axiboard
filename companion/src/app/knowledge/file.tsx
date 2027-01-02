// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { KEmpty, KError, KLoading, kstyles, SymbolRow } from '@/components/knowledge/parts';
import { openSymbol } from '@/components/knowledge/views';
import { baseName } from '@/files/computer-path';
import { useKnowledgeQuery } from '@/knowledge/queries';
import { colors } from '@/theme';
import { searchResults } from '@axiboard/shared/knowledge-model';

/** The functions, classes and routes of a file in the code graph of its folder, each leading to who calls it and what it calls. */
export default function KnowledgeFileScreen() {
  const { projectId = '', folder = '', path = '' } = useLocalSearchParams<{ projectId: string; folder: string; path: string }>();
  const found = useKnowledgeQuery(projectId, folder, 'search_graph', { file_pattern: path, limit: 200 }, !!path);
  const all = found.data ? searchResults(found.data).items : null;
  // The pattern is a part of a path: `a.ts` is in `lib/a.ts` too.
  const items = all?.filter((item) => !item.file || item.file === path) ?? null;
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: `Symbols · ${baseName(path)}` }} />
      <ScrollView contentContainerStyle={kstyles.page}>
        {found.isLoading ? <KLoading /> : null}
        {found.error ? <KError error={found.error} /> : null}
        {items?.length === 0 ? <KEmpty>The graph has no symbol of this file.</KEmpty> : null}
        {items?.map((item) => (
          <SymbolRow key={item.qn} item={item} onPress={() => openSymbol(projectId, folder, item.qn)} />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1, backgroundColor: colors.background } });
