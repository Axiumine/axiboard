// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState } from 'react';
import { Modal, Pressable, SectionList, StyleSheet, Text, View } from 'react-native';

import { Field } from '@/components/form';
import { ModalKeyboard } from '@/components/ModalKeyboard';
import { useWindowInsets } from '@/layout/bottomInset';
import { colors, spacing } from '@/theme';
import type { WidgetId } from '@axiboard/shared/overview/catalog';
import { findWidgets } from '@axiboard/shared/overview/catalogue';
import type { Items } from '@axiboard/shared/overview/edit';
import type { CatalogEntry } from '@axiboard/shared/overview/types';
import { Tool } from './controls';

type PickProps = { entry: CatalogEntry<WidgetId>; isPlaced: boolean; onPick: (id: string, isPlaced: boolean) => void };

function Pick({ entry: { id, title, about }, isPlaced, onPick }: PickProps) {
  return (
    <Pressable onPress={() => onPick(id, isPlaced)} style={({ pressed }) => [styles.pick, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={isPlaced ? `${title}, in the Overview: show it` : `Add ${title}`} accessibilityHint={about}>
      <View style={styles.words}>
        <Text style={[styles.name, isPlaced && styles.isPlaced]}>{title}</Text>
        <Text style={styles.about}>{about}</Text>
      </View>
      <Ionicons name={isPlaced ? 'checkmark' : 'add'} size={20} color={isPlaced ? colors.running : colors.accent} />
    </Pressable>
  );
}

type CatalogueProps = {
  items: Items;
  onAdd: (id: string) => void;
  /** Goes to one that is in the Overview. */
  onShow: (id: string) => void;
  onClose: () => void;
};

/** The widgets to choose from, by the tab they come from; the ones that are in the Overview are marked. */
function Catalogue({ items, onAdd, onShow, onClose }: CatalogueProps) {
  const [query, setQuery] = useState('');
  const sections = useMemo(() => findWidgets(query, null).map(({ tab, name, entries }) => ({ key: tab, name, data: entries })), [query]);
  const placed = useMemo(() => new Set(items.map(({ id }) => id)), [items]);
  return (
    <>
      <View style={styles.head}>
        <Text style={styles.title} accessibilityRole="header">
          Add widgets
        </Text>
        <Tool label="Close" onPress={onClose} />
      </View>
      <View style={styles.search}>
        <Field value={query} onChangeText={setQuery} placeholder="Search widgets" accessibilityLabel="Search widgets" returnKeyType="search" style={styles.field} />
      </View>
      <SectionList
        sections={sections}
        keyExtractor={({ id }) => id}
        extraData={placed}
        renderSectionHeader={({ section: { name, data } }) => (
          <Text style={styles.group} accessibilityRole="header">
            {name} <Text style={styles.count}>{data.length}</Text>
          </Text>
        )}
        renderItem={({ item }) => <Pick entry={item} isPlaced={placed.has(item.id)} onPick={(id, isPlaced) => (isPlaced ? onShow : onAdd)(id)} />}
        ListEmptyComponent={
          <Text style={styles.none} aria-live="polite">
            No widget with these words.
          </Text>
        }
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.list}
      />
    </>
  );
}

/** The catalogue over the whole window. It stays open: more than one can be added. */
export function AddSheet({ visible, ...catalogue }: CatalogueProps & { visible: boolean }) {
  const insets = useWindowInsets();
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={catalogue.onClose} statusBarTranslucent navigationBarTranslucent>
      <ModalKeyboard style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        {/* Made afresh at each opening: no search left from the last time. */}
        <View style={styles.page}>{visible ? <Catalogue {...catalogue} /> : null}</View>
      </ModalKeyboard>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  page: { flex: 1, width: '100%', maxWidth: 720, alignSelf: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  search: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  field: { minHeight: 44 },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  group: { color: colors.textDim, fontSize: 13, fontWeight: '600', paddingTop: spacing.lg, paddingBottom: spacing.xs },
  count: { color: colors.textFaint, fontWeight: '400' },
  pick: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  pressed: { opacity: 0.6 },
  words: { flex: 1 },
  name: { color: colors.text, fontSize: 15 },
  isPlaced: { color: colors.textDim },
  about: { color: colors.textDim, fontSize: 13, lineHeight: 18, marginTop: 2 },
  none: { color: colors.textDim, fontSize: 15, textAlign: 'center', paddingVertical: spacing.xl },
});
