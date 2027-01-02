// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search of the pull requests over their list: the field, the line that says how far it has read, and the words it
// found marked in a title. And the People filter's choices.
import Ionicons from '@expo/vector-icons/Ionicons';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/pulls/Avatar';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { searchLine, type SearchProgress } from '@/pulls/narrowed';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import { prMarkPieces, prTogglePerson, type PersonChoice, type Search } from '@axiboard/shared/pulls-search';

export function PullsSearchField({ text, onText }: { text: string; onText: (text: string) => void }) {
  return (
    <View style={styles.field} accessibilityRole="search">
      <Ionicons name="search" size={ON_COMPUTER ? 14 : 18} color={colors.textDim} />
      <VoiceInput
        value={text}
        onChangeText={onText}
        placeholder="Search titles, comments, files"
        placeholderTextColor={colors.textFaint}
        style={styles.input}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        accessibilityLabel="Search pull requests"
        accessibilityHint="Words in a title, a description or a comment, or in a changed file's path, never in the code. A word with * or ? is a pattern for the files: *.sql finds the pull requests that change a .sql file."
      />
      {text ? (
        <Pressable onPress={() => onText('')} hitSlop={6} style={styles.clear} accessibilityRole="button" accessibilityLabel="Clear search">
          <Ionicons name="close" size={16} color={colors.textDim} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function PullsSearchLine({ progress, matches, onRetry }: { progress: SearchProgress; matches: number; onRetry: () => void }) {
  const { text, state } = searchLine(progress, matches);
  return (
    <View style={styles.line} accessibilityLiveRegion="polite">
      {state === 'reading' ? <ActivityIndicator size="small" color={colors.accent} /> : null}
      <Text style={[styles.lineText, state === 'failed' && { color: colors.danger }]}>{text}</Text>
      {state === 'failed' ? (
        <Pressable onPress={onRetry} accessibilityRole="button">
          <Text style={styles.link}>Retry</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A text with the words the search found in it marked; inside a Text. */
export function Marked({ text, search }: { text: string; search: Search }) {
  return prMarkPieces(text, search).map((piece, at) => (
    <Text key={at} style={piece.hit ? styles.hit : undefined}>
      {piece.text}
    </Text>
  ));
}

/** The authors, the account's own first, each with how many it wrote; Everyone takes the choice away. */
export function PeopleChoices({ choices, people, onPeople }: { choices: readonly PersonChoice[]; people: string[]; onPeople: (people: string[]) => void }) {
  return (
    <>
      {choices.length ? null : <Text style={styles.none}>No pull requests listed yet.</Text>}
      {choices.map(({ login, avatar, you, count }) => {
        const on = people.includes(login);
        return (
          <Pressable key={login} onPress={() => onPeople(prTogglePerson(people, login))} style={({ pressed }) => [styles.person, pressed && styles.pressed]} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${login}${you ? ', you' : ''}, ${count}`}>
            <Ionicons name={on ? 'checkbox' : 'square-outline'} size={20} color={on ? colors.accent : colors.textDim} />
            <Avatar login={login} url={avatar} />
            <Text style={styles.login} numberOfLines={1}>
              {login}
              {you ? <Text style={styles.you}> you</Text> : null}
            </Text>
            <Text style={styles.count}>{count}</Text>
          </Pressable>
        );
      })}
      {people.length ? (
        <Pressable onPress={() => onPeople([])} style={({ pressed }) => [styles.person, pressed && styles.pressed]} accessibilityRole="button">
          <Text style={styles.link}>Everyone</Text>
        </Pressable>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  field: { height: ON_COMPUTER ? 34 : 44, flexDirection: 'row', alignItems: 'center', marginHorizontal: spacing.lg, marginBottom: spacing.sm, paddingStart: spacing.sm + 2, paddingEnd: 4, borderRadius: 8, backgroundColor: colors.surface },
  input: { flex: 1, minWidth: 0, alignSelf: 'stretch', paddingHorizontal: 6, paddingVertical: 0, color: colors.text, fontSize: ON_COMPUTER ? 13 : 15 },
  clear: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  lineText: { flexShrink: 1, color: colors.textFaint, fontSize: 13 },
  link: { color: colors.accent, fontSize: 15 },
  hit: { backgroundColor: 'rgba(224,160,80,0.35)' },
  none: { color: colors.textFaint, fontSize: 13, textAlign: 'center', padding: spacing.lg },
  person: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.xl, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  login: { flex: 1, minWidth: 0, color: colors.text, fontSize: 17 },
  you: { color: colors.textFaint, fontSize: 13 },
  count: { color: colors.textDim, fontSize: 15 },
  pressed: { backgroundColor: colors.surface },
});
