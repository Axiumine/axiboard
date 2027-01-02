// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search field over a list of projects or sessions, with the buttons of an editor in it. It starts narrow, with what
// stands `beside` it, and takes the whole row while it is written in.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type TextInputInstance } from 'react-native';

import { searchStyles } from '@/components/search/SearchControls';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { SIDE_FIELD } from '@/computer/look';
import { ON_COMPUTER } from '@/shell/words';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { SEARCH_OPTIONS, type ListSearch } from '@axiboard/shared/list-search';

const MARKS: Record<keyof ListSearch, string> = { matchCase: 'Aa', wholeWord: 'ab', isRegex: '.*', titlesOnly: 'Tt' };

/** A press on a button of the field takes the cursor from it for a moment: the field stays wide that long. */
const LINGER_MS = 200;

function useWide(): { wide: boolean; enter: () => void; leave: () => void } {
  const [wide, setWide] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const enter = () => {
    clearTimeout(timer.current);
    setWide(true);
  };
  const leave = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setWide(false), LINGER_MS);
  };
  return { wide, enter, leave };
}

type Props = {
  query: string;
  onQuery: (text: string) => void;
  label: string;
  /** The buttons and whether each is on; "Search titles only" shows where it is given. */
  options: Partial<ListSearch>;
  onOption: (option: keyof ListSearch, on: boolean) => void;
  /** Why the text is not searched: said under the field. */
  error: string | null;
  beside?: ReactNode;
};

export function ListSearchField({ query, onQuery, label, options, onOption, error, beside }: Props) {
  const input = useRef<TextInputInstance>(null);
  const { wide, enter, leave } = useWide();
  // An older computer searches in one way only.
  const isPrecise = useCapability('find-sessions');
  const buttons = SEARCH_OPTIONS.filter(([option]) => option in options && (isPrecise || option === 'titlesOnly') && (wide || options[option]));
  return (
    <>
      <View style={styles.row}>
        {/* The frame lights up, not the text in it (page-look.ts). */}
        <View accessibilityRole="search" style={[styles.field, wide && styles.wide, error !== null && styles.wrong]}>
          <Ionicons name="search" size={ON_COMPUTER ? 14 : 18} color={colors.textDim} />
          <VoiceInput ref={input} value={query} onChangeText={onQuery} onFocus={enter} onBlur={leave} placeholder="Search" placeholderTextColor={colors.textFaint} style={styles.input} autoCorrect={false} autoCapitalize="none" accessibilityLabel={label} />
          {query ? (
            <Pressable onPress={() => onQuery('')} hitSlop={6} style={styles.button} accessibilityRole="button" accessibilityLabel="Clear search">
              <Ionicons name="close" size={16} color={colors.textDim} />
            </Pressable>
          ) : null}
          {buttons.map(([option, name]) => {
            const on = options[option] === true;
            const press = () => {
              onOption(option, !on);
              if (wide) input.current?.focus();
            };
            return (
              <Pressable key={option} onPress={press} hitSlop={4} style={[styles.button, on && styles.on]} accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ selected: on }}>
                <Text style={[styles.mark, option === 'wholeWord' && searchStyles.underline, option === 'isRegex' && searchStyles.mono, on && styles.markOn]} aria-hidden>
                  {MARKS[option]}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {wide ? null : beside}
      </View>
      {error === null ? null : (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      )}
    </>
  );
}

const BUTTON = ON_COMPUTER ? 24 : 36;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: ON_COMPUTER ? 6 : spacing.sm },
  field: { flex: 1, minWidth: 0, height: ON_COMPUTER ? 34 : 44, flexDirection: 'row', alignItems: 'center', gap: 2, paddingStart: spacing.sm + 2, paddingEnd: 4, borderRadius: 8, borderWidth: 1, borderColor: 'transparent', backgroundColor: colors.surface, ...SIDE_FIELD },
  wide: { borderColor: colors.accent },
  wrong: { borderColor: colors.danger },
  input: { flex: 1, minWidth: 0, alignSelf: 'stretch', paddingHorizontal: 6, paddingVertical: 0, color: colors.text, fontSize: ON_COMPUTER ? 13 : 15 },
  button: { width: BUTTON, height: BUTTON, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  on: { backgroundColor: 'rgba(128,136,255,0.22)' },
  mark: { color: colors.textDim, fontSize: ON_COMPUTER ? 12 : 14, fontWeight: '600' },
  markOn: { color: colors.text },
  error: { color: colors.danger, fontSize: 12 },
});
