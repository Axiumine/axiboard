// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Under each text of an issue's page: its reactions, one more of them, and the menu of what the account may do with it
// (copy the link, edit, hide, delete). What cannot be undone is asked first, in the desktop's words.
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { useState, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Sheet, type SheetOption } from '@/components/Sheet';
import { isDescription, type IssueText, type TextChanges } from '@/issues/texts';
import { colors, spacing } from '@/theme';
import { DELETE_COMMENT_TEXT } from '@axiboard/shared/issues-model';

type Menu = { kind: 'more' | 'react' | 'hide'; text: IssueText };

type Props = {
  texts: readonly IssueText[];
  changes: TextChanges;
  /** Sends a change, saying meanwhile what is being done; without words a reaction, which says nothing. */
  onChange: (doing: string | null, params: Record<string, unknown>) => void;
  onEdit: (text: IssueText) => void;
};

export type TextTools = {
  /** What goes under a text of the page, by the key of its entry. */
  under: (key: string) => ReactNode;
  /** The text of a hidden comment once it was asked for. */
  shownBody: (key: string) => string | undefined;
  sheet: ReactNode;
};

export function useIssueTexts({ texts, changes, onChange, onEdit }: Props): TextTools {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const textOf = (key: string) => texts.find((text) => text.key === key);
  const isShut = (text: IssueText) => text.hidden !== null && !shown.has(text.key);
  const { give } = changes;
  const react = (text: IssueText, name: string) => give && onChange(null, give.react(text, name));

  const remove = (text: IssueText) =>
    Alert.alert('Delete comment', DELETE_COMMENT_TEXT, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => onChange('Deleting the comment', changes.remove(text)) },
    ]);

  const moreOptions = (text: IssueText): SheetOption[] => {
    const options: SheetOption[] = [
      {
        label: 'Copy link',
        onPress: () => {
          Clipboard.setStringAsync(text.url).catch(() => {});
        },
      },
    ];
    const { hide } = changes;
    if (text.can.update) options.push({ label: 'Edit', onPress: () => onEdit(text) });
    if (hide && text.can.hide) options.push(text.hidden === null ? { label: 'Hide…', stay: true, onPress: () => setMenu({ kind: 'hide', text }) } : { label: 'Show comment', onPress: () => onChange('Showing the comment', hide.show(text)) });
    if (text.can.delete) options.push({ label: 'Delete…', destructive: true, onPress: () => remove(text) });
    return options;
  };

  const optionsOf = ({ kind, text }: Menu): SheetOption[] => {
    if (kind === 'more') return moreOptions(text);
    if (kind === 'react') return (give?.reactions ?? []).map(({ name, label }) => ({ label, hint: text.reactions.some((given) => given.name === name && given.isMine) ? 'given' : undefined, onPress: () => react(text, name) }));
    return (changes.hide?.reasons ?? []).map(({ key, label }) => ({ label, onPress: () => changes.hide && onChange('Hiding the comment', changes.hide.hide(text, key)) }));
  };
  const titleOf = ({ kind, text }: Menu): string => ({ react: 'Add a reaction', hide: 'Hide the comment as…', more: `${text.author}'s ${isDescription(text) ? 'description' : 'comment'}` })[kind];

  return {
    under: (key) => {
      const text = textOf(key);
      if (!text) return null;
      return <Under text={text} isShut={isShut(text)} onShow={() => setShown(new Set([...shown, key]))} onReact={(name) => react(text, name)} onAdd={() => setMenu({ kind: 'react', text })} onMore={() => setMenu({ kind: 'more', text })} />;
    },
    shownBody: (key) => {
      const text = textOf(key);
      return text && text.hidden !== null && !isShut(text) ? text.body : undefined;
    },
    sheet: <Sheet visible={!!menu} title={menu ? titleOf(menu) : ''} options={menu ? optionsOf(menu) : []} onClose={() => setMenu(null)} />,
  };
}

function Under({ text, isShut, onShow, onReact, onAdd, onMore }: { text: IssueText; isShut: boolean; onShow: () => void; onReact: (name: string) => void; onAdd: () => void; onMore: () => void }) {
  return (
    <View style={styles.row}>
      {isShut ? (
        <Pressable onPress={onShow} accessibilityRole="button">
          <Text style={styles.link}>Show it</Text>
        </Pressable>
      ) : null}
      {text.reactions.map(({ name, emoji, count, isMine }) => (
        <Pressable
          key={name}
          onPress={() => onReact(name)}
          disabled={!text.can.react}
          style={[styles.reaction, isMine && styles.mine]}
          accessibilityRole="button"
          accessibilityLabel={`${emoji} ${count}`}
          accessibilityHint={isMine ? 'Take your reaction back' : 'React too'}
          accessibilityState={{ selected: isMine, disabled: !text.can.react }}
        >
          <Text style={styles.count}>
            {emoji} {count}
          </Text>
        </Pressable>
      ))}
      {text.can.react ? (
        <Pressable onPress={onAdd} hitSlop={4} style={styles.tool} accessibilityRole="button" accessibilityLabel="Add a reaction">
          <Ionicons name="happy-outline" size={17} color={colors.textDim} />
        </Pressable>
      ) : null}
      <Pressable onPress={onMore} hitSlop={4} style={styles.tool} accessibilityRole="button" accessibilityLabel={`More for ${text.author}'s ${isDescription(text) ? 'description' : 'comment'}`}>
        <Ionicons name="ellipsis-horizontal" size={17} color={colors.textDim} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs },
  link: { color: colors.accent, fontSize: 14, paddingVertical: spacing.xs, paddingRight: spacing.sm },
  reaction: { height: 30, paddingHorizontal: spacing.sm, borderRadius: 15, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' },
  mine: { borderColor: colors.accent, backgroundColor: 'rgba(128,136,255,0.12)' },
  count: { color: colors.text, fontSize: 13 },
  tool: { width: 36, height: 32, alignItems: 'center', justifyContent: 'center' },
});
