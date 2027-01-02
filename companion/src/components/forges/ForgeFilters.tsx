// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over a list of issues, merge requests or pipelines: the search, and the filters as the desktop's menus, each a button
// that opens its choices. What is chosen is the caller's: the list is read again for it.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useDeferredValue, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ErrorText, Field, PrimaryButton } from '@/components/form';
import { Sheet } from '@/components/Sheet';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { useChoices, type Choice, type ChoiceKind, type ChoiceSource } from '@/forges/choices';
import { labelColor } from '@/gitlab/model';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';

/** A choice of a filter; '' stands for any. */
export type FilterChoice = { value: string; label: string };

export type ForgeFilter = {
  key: string;
  label: string;
  /** Whether it narrows the list (or orders it) now. */
  isOn: boolean;
  /** The choices that are always there. */
  choices: readonly FilterChoice[];
  /** The repository's own, after them: read as the filter opens. */
  from?: { source: ChoiceSource; kind: ChoiceKind };
  /** More choices that come from the repository's own: any label of a scope. */
  moreOf?: (labels: string[]) => string[];
  /** Several at once, then Done; else a tap on one chooses it. */
  isMany?: boolean;
  value: readonly string[];
  onChange: (value: string[]) => void;
};

export type ForgeSearch = { text: string; placeholder: string; hint?: string; onSearch: (text: string) => void };

type Props = { search?: ForgeSearch | readonly ForgeSearch[]; filters: readonly ForgeFilter[]; /** Takes every filter away; without it there is none. */ onClear?: () => void };

export function ForgeFilters({ search, filters, onClear }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const filter = filters.find((item) => item.key === open);
  return (
    <View style={styles.bar}>
      {/* A search that a filter changed is a new field, with the new text. */}
      <View style={styles.fields}>
        {[search ?? []].flat().map((field) => (
          <SearchField key={`${field.placeholder}:${field.text}`} {...field} />
        ))}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.buttons} keyboardShouldPersistTaps="handled">
        {filters.map(({ key, label, isOn }) => (
          <Pressable key={key} onPress={() => setOpen(key)} style={[styles.button, isOn && styles.on]} accessibilityRole="button" accessibilityState={{ selected: isOn }}>
            <Text style={[styles.buttonText, isOn && styles.onText]}>{label}</Text>
            <Ionicons name="chevron-down" size={12} color={isOn ? colors.accent : colors.textFaint} />
          </Pressable>
        ))}
        {onClear ? (
          <Pressable onPress={onClear} style={styles.clearAll} accessibilityRole="button">
            <Text style={styles.link}>Clear filter</Text>
          </Pressable>
        ) : null}
      </ScrollView>
      {filter ? (
        <Sheet visible title={filter.label} onClose={() => setOpen(null)}>
          <Choices
            filter={filter}
            onDone={(value) => {
              setOpen(null);
              filter.onChange(value);
            }}
          />
        </Sheet>
      ) : null}
    </View>
  );
}

function SearchField({ text, placeholder, hint, onSearch }: ForgeSearch) {
  const [typed, setTyped] = useState(text);
  return (
    <View style={styles.field} accessibilityRole="search">
      <Ionicons name="search" size={ON_COMPUTER ? 14 : 18} color={colors.textDim} />
      <VoiceInput value={typed} onChangeText={setTyped} onSubmitEditing={() => onSearch(typed.trim())} placeholder={placeholder} placeholderTextColor={colors.textFaint} style={styles.input} autoCorrect={false} autoCapitalize="none" returnKeyType="search" accessibilityLabel={placeholder} accessibilityHint={hint} />
      {typed ? (
        <Pressable
          onPress={() => {
            setTyped('');
            if (text) onSearch('');
          }}
          hitSlop={6}
          style={styles.clear}
          accessibilityRole="button"
          accessibilityLabel={placeholder.startsWith('Search') ? 'Clear search' : `Clear ${placeholder.toLowerCase()}`}
        >
          <Ionicons name="close" size={16} color={colors.textDim} />
        </Pressable>
      ) : null}
    </View>
  );
}

type Drawn = FilterChoice & { color?: string };
type ChoicesProps = { filter: ForgeFilter; onDone: (value: string[]) => void };

function Choices(props: ChoicesProps) {
  const { from } = props.filter;
  return from ? <RepoChoices {...props} from={from} /> : <ChoiceList {...props} own={[]} />;
}

/** The repository's own are filtered by the computer: it may have more than it gives at once. */
function RepoChoices({ from, ...props }: ChoicesProps & { from: NonNullable<ForgeFilter['from']> }) {
  const [query, setQuery] = useState('');
  const read = useChoices(from.source, from.kind, useDeferredValue(query.trim()), true);
  const found = (read.data?.choices ?? []).map(({ label, color }: Choice): Drawn => ({ value: label, label, color }));
  const more = props.filter.moreOf?.(found.map((choice) => choice.value)) ?? [];
  const own = [...more.map((value) => ({ value, label: value })), ...found];
  return (
    <>
      <View style={styles.pad}>
        <Field value={query} onChangeText={setQuery} placeholder="Filter" accessibilityLabel="Filter" />
        {read.isLoading ? <ActivityIndicator color={colors.accent} /> : null}
        <ErrorText>{read.error?.message}</ErrorText>
      </View>
      <ChoiceList {...props} own={own} />
    </>
  );
}

function ChoiceList({ filter, own, onDone }: ChoicesProps & { own: readonly Drawn[] }) {
  const { choices, value, isMany } = filter;
  const [picked, setPicked] = useState<readonly string[]>(value);
  const known = [...choices, ...own];
  // What is chosen stays listed even when the computer did not give it.
  const unseen = picked.filter((item) => item && !known.some((choice) => choice.value === item)).map((item) => ({ value: item, label: item }));
  const has = (item: string) => (item ? picked.includes(item) : !picked.length);
  const flip = (item: string) => {
    if (!isMany) onDone(item ? [item] : []);
    else setPicked(picked.includes(item) ? picked.filter((other) => other !== item) : [...picked, item]);
  };
  const drawn: Drawn[] = [...choices, ...unseen, ...own];
  return (
    <>
      {drawn.map((choice) => (
        <Pressable key={choice.value} onPress={() => flip(choice.value)} style={({ pressed }) => [styles.option, pressed && styles.pressed]} accessibilityRole={isMany ? 'checkbox' : 'radio'} accessibilityState={{ checked: has(choice.value) }}>
          <Ionicons name={isMany ? (has(choice.value) ? 'checkbox' : 'square-outline') : has(choice.value) ? 'radio-button-on' : 'radio-button-off'} size={20} color={has(choice.value) ? colors.accent : colors.textDim} />
          <Text style={[styles.optionText, choice.color ? { color: labelColor(choice.color) ?? colors.text } : null]} numberOfLines={1}>
            {choice.label}
          </Text>
        </Pressable>
      ))}
      {isMany ? (
        <View style={styles.pad}>
          <PrimaryButton label="Done" onPress={() => onDone([...picked])} />
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  bar: { gap: spacing.sm },
  fields: { flexDirection: 'row', gap: spacing.sm },
  field: { flex: 1, minWidth: 0, height: ON_COMPUTER ? 34 : 44, flexDirection: 'row', alignItems: 'center', paddingStart: spacing.sm + 2, paddingEnd: 4, borderRadius: 8, backgroundColor: colors.surface },
  input: { flex: 1, minWidth: 0, alignSelf: 'stretch', paddingHorizontal: 6, paddingVertical: 0, color: colors.text, fontSize: ON_COMPUTER ? 13 : 15 },
  clear: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  buttons: { gap: spacing.sm, alignItems: 'center' },
  button: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 34, paddingHorizontal: spacing.sm + 2, borderRadius: 6, borderWidth: 1, borderColor: colors.border },
  on: { borderColor: colors.accent, backgroundColor: 'rgba(128,136,255,0.12)' },
  buttonText: { color: colors.textDim, fontSize: 13 },
  onText: { color: colors.accent },
  clearAll: { height: 34, justifyContent: 'center', paddingHorizontal: spacing.sm },
  link: { color: colors.accent, fontSize: 13 },
  pad: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.xs },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 46, paddingHorizontal: spacing.xl, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  optionText: { flex: 1, minWidth: 0, color: colors.text, fontSize: 16 },
  pressed: { backgroundColor: colors.surface },
});
