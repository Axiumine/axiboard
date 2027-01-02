// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search of the session map and its filters, with what they leave out counted.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ListSearchField } from '@/components/search/ListSearchField';
import type { MapModel } from '@/session-map/model';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import { FILTER_KEYS, FILTER_WORDS, isFiltering, NO_FILTERS, type FilterKey, type Leaves } from '@axiboard/shared/session-map/filters';
import { FilterSheet, Tick, choiceName } from './FilterSheet';

/** What a filter's button says: its name, and what is chosen in it. */
function chipWords(model: MapModel, key: FilterKey): string {
  const chosen = model.filters.chosen[key];
  if (!chosen.length) return FILTER_WORDS[key];
  const one = chosen.length === 1 ? model.choices[key].find(({ value }) => value === chosen[0]) : undefined;
  return `${FILTER_WORDS[key]}: ${one ? choiceName(key, one) : chosen.length}`;
}

const withLeaves = (hides: readonly Leaves[], key: Leaves, isOn: boolean): Leaves[] => [...hides.filter((one) => one !== key), ...(isOn ? [key] : [])];

function Chips({ model, onOpen }: { model: MapModel; onOpen: (key: FilterKey) => void }) {
  const { filters, change, seen, alone } = model;
  const counts = [seen.dimmed && `${seen.dimmed} dimmed`, seen.hidden && `${seen.hidden} hidden`].filter(Boolean).join(', ');
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
      {FILTER_KEYS.map((key) => {
        const on = filters.chosen[key].length > 0;
        return (
          <Pressable key={key} onPress={() => onOpen(key)} style={[styles.chip, on && styles.on]} accessibilityRole="button" accessibilityLabel={`Filter by ${chipWords(model, key)}`}>
            {on && filters.hides.includes(key) ? <Ionicons name="eye-off-outline" size={13} color={colors.text} /> : null}
            <Text style={[styles.text, on && styles.textOn]}>{chipWords(model, key)}</Text>
            <Ionicons name="chevron-down" size={12} color={colors.textDim} />
          </Pressable>
        );
      })}
      {filters.query.trim() ? <Tick label="Hide what is not found" checked={filters.hides.includes('query')} onPress={() => change({ hides: withLeaves(filters.hides, 'query', !filters.hides.includes('query')) })} /> : null}
      <Tick label={`Sessions with no link (${alone})`} checked={filters.showsAlone} onPress={() => change({ showsAlone: !filters.showsAlone })} />
      {isFiltering(filters) ? (
        <Pressable onPress={() => change({ chosen: NO_FILTERS.chosen, query: '' })} style={styles.clear} accessibilityRole="button">
          <Text style={styles.clearText}>Clear</Text>
        </Pressable>
      ) : null}
      {counts ? (
        <Text style={styles.count} accessibilityLiveRegion="polite">
          {counts}
        </Text>
      ) : null}
    </ScrollView>
  );
}

export function MapFilterBar({ model }: { model: MapModel }) {
  const { filters, change, choices, seen } = model;
  const [open, setOpen] = useState<FilterKey | null>(null);
  return (
    <View style={styles.bar}>
      <View style={styles.search}>
        <ListSearchField query={filters.query} onQuery={(query) => change({ query })} label="Find in the map" options={filters.options} onOption={(option, on) => change({ options: { ...filters.options, [option]: on } })} error={seen.error} />
      </View>
      <Chips model={model} onOpen={setOpen} />
      <FilterSheet
        filter={open}
        choices={open ? choices[open] : []}
        chosen={open ? filters.chosen[open] : []}
        hides={!!open && filters.hides.includes(open)}
        onChosen={(values) => change({ chosen: { ...filters.chosen, [open!]: values } })}
        onHides={(hides) => change({ hides: withLeaves(filters.hides, open!, hides) })}
        onClose={() => setOpen(null)}
      />
    </View>
  );
}

const HIGH = ON_COMPUTER ? 30 : 44;

const styles = StyleSheet.create({
  bar: { paddingTop: spacing.sm, gap: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  search: { maxWidth: 520, paddingHorizontal: spacing.sm },
  chips: { alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, paddingBottom: spacing.xs },
  chip: { minHeight: HIGH, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: spacing.md, borderRadius: 8, backgroundColor: colors.surface },
  on: { backgroundColor: 'rgba(128,136,255,0.22)' },
  text: { color: colors.textDim, fontSize: 13 },
  textOn: { color: colors.text, fontWeight: '600' },
  clear: { minHeight: HIGH, justifyContent: 'center', paddingHorizontal: spacing.sm },
  clearText: { color: colors.accent, fontSize: 13 },
  count: { color: colors.textFaint, fontSize: 12.5 },
});
