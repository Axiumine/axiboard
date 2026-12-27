// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Modal, StyleSheet, Text, View } from 'react-native';

import { Chips, ErrorText, Field, Hint } from '@/components/form';
import { ModalKeyboard } from '@/components/ModalKeyboard';
import { factoryModels } from '@/factory/queries';
import { loadedOf, pickerView, type ModelRow } from '@/factory/provider-picker-model';
import { useWindowInsets } from '@/layout/bottomInset';
import { queryClient } from '@/remote/query';
import { colors, spacing } from '@/theme';
import { PICKER_TEXT } from '@axiboard/shared/factory-model-list';
import { FactoryButton } from './FactoryButton';

const KEY = ['factory-models'];
const FILTERS = [
  { key: 'all', label: PICKER_TEXT.all },
  { key: 'free', label: PICKER_TEXT.freeOnly },
] as const;

/** One model: its name and id, when it goes away, its prices and context, and the button that chooses it (not for a model that cannot call tools). */
function Row({ row, onPick }: { row: ModelRow; onPick: (id: string) => void }) {
  return (
    <View style={[styles.row, row.chosen && styles.chosen]}>
      <View style={styles.flex}>
        <Text style={styles.name}>{row.name}</Text>
        <Text style={styles.id}>{row.id}</Text>
        {row.expires ? <Text style={styles.warn}>{row.expires}</Text> : null}
        <Text style={styles.figures}>
          {PICKER_TEXT.columns[1]} {row.input} · {PICKER_TEXT.columns[2]} {row.output} · {PICKER_TEXT.columns[3]} {row.context} · {PICKER_TEXT.columns[4]} {row.tools}
        </Text>
        {row.reason ? <Text style={styles.id}>{row.reason}</Text> : null}
      </View>
      <FactoryButton label={row.button} disabled={row.reason !== null} onPress={() => onPick(row.id)} />
    </View>
  );
}

/**
 * The list of OpenRouter's models a stage that runs on OpenCode picks from, over the whole screen: a filter by name, Free only,
 * Refresh (read again from OpenRouter), the prices and context of each, and the model chosen now marked. `onPick` gets the id
 * without openrouter/, and the picker closes.
 */
export function FactoryModelPicker({ current, onPick, onClose }: { current: string | null; onPick: (id: string) => void; onClose: () => void }) {
  const insets = useWindowInsets();
  const list = useQuery({ queryKey: KEY, queryFn: () => factoryModels(false), staleTime: 60_000 });
  const [freeOnly, setFreeOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const loaded = loadedOf(list.data, list.error);
  const view = loaded && 'models' in loaded ? pickerView(loaded.models, { freeOnly, query, current }) : null;

  const refresh = async () => {
    setRefreshing(true);
    setRefreshError(null);
    try {
      queryClient.setQueryData(KEY, await factoryModels(true));
    } catch (err: any) {
      setRefreshError(err.message);
    } finally {
      setRefreshing(false);
    }
  };
  const pick = (id: string) => {
    onPick(id);
    onClose();
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <ModalKeyboard style={[styles.page, { paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom }]}>
        <View style={styles.head}>
          <Text style={styles.title}>{PICKER_TEXT.title}</Text>
          <FactoryButton label={PICKER_TEXT.close} onPress={onClose} />
        </View>
        <View style={styles.filters}>
          <Chips items={FILTERS} selected={freeOnly ? 'free' : 'all'} onSelect={(key) => setFreeOnly(key === 'free')} />
          <Field value={query} onChangeText={setQuery} placeholder={PICKER_TEXT.filter} accessibilityLabel={PICKER_TEXT.filterLabel} />
          <View style={styles.actions}>
            <FactoryButton
              label={PICKER_TEXT.refresh}
              disabled={refreshing || list.isFetching}
              onPress={() => {
                void refresh();
              }}
            />
          </View>
        </View>
        {list.isLoading || refreshing ? <ActivityIndicator color={colors.accent} style={styles.loading} accessibilityLabel={PICKER_TEXT.loading} /> : null}
        {loaded && 'error' in loaded ? <ErrorText>{loaded.error}</ErrorText> : null}
        <ErrorText>{refreshError}</ErrorText>
        {view ? (
          <>
            <Hint>{view.copy}</Hint>
            {view.freeNote ? <Hint>{view.freeNote}</Hint> : null}
            {view.empty ? <Text style={styles.empty}>{view.empty}</Text> : null}
            <FlatList data={view.rows} keyExtractor={(row) => row.id} renderItem={({ item }) => <Row row={item} onPick={pick} />} keyboardShouldPersistTaps="handled" />
          </>
        ) : null}
      </ModalKeyboard>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background, paddingHorizontal: spacing.lg, gap: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.text, fontSize: 17, fontWeight: '600', flex: 1 },
  filters: { gap: spacing.sm },
  actions: { flexDirection: 'row' },
  loading: { marginVertical: spacing.md },
  empty: { color: colors.textFaint, fontSize: 13, paddingVertical: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  chosen: { backgroundColor: 'rgba(128,136,255,0.10)' },
  flex: { flex: 1 },
  name: { color: colors.text, fontSize: 15 },
  id: { color: colors.textFaint, fontSize: 12 },
  warn: { color: colors.attention, fontSize: 12 },
  figures: { color: colors.textDim, fontSize: 12, marginTop: 2 },
});
