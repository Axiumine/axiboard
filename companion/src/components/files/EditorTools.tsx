// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the desktop has in its editor's right-click menu and status bar: the commands on the lines and the folds, the
// indentation, the line ends, the language, and how the editors are drawn. A sheet has all of it; where there is room a line
// under the text says what the file is written with, and each word of it opens its own choices.
import { useEffect, useState, type RefObject } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { CodeEditorHandle } from '@/components/files/CodeEditor';
import { Sheet, type SheetOption } from '@/components/Sheet';
import type { EditorPlace, EditorPrefs, EditorTool } from '@/editor/bridge';
import type { useEditorPrefs } from '@/editor/prefs';
import { colors, spacing } from '@/theme';
import type { LineEnds } from '@axiboard/shared/line-ends';

export type ToolsMenu = 'tools' | 'indent' | 'ends' | 'language';

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });
const AFTER_SHEET_MS = Platform.OS === 'ios' ? 450 : 0;

const LINES: [EditorTool, string][] = [
  ['lineComment', 'Toggle line comment'],
  ['blockComment', 'Toggle block comment'],
  ['sortAscending', 'Sort lines ascending'],
  ['sortDescending', 'Sort lines descending'],
  ['deleteDuplicates', 'Delete duplicate lines'],
  ['joinLines', 'Join lines'],
  ['trimBlanks', 'Trim trailing whitespace'],
  ['upperCase', 'Transform to uppercase'],
  ['lowerCase', 'Transform to lowercase'],
  ['titleCase', 'Transform to title case'],
];
const FOLDS: [EditorTool, string][] = [
  ['foldAll', 'Fold all'],
  ['unfoldAll', 'Unfold all'],
];
const PREFS: [keyof EditorPrefs, string, string][] = [
  ['whitespace', 'Show whitespace', '¶'],
  ['stickyScroll', 'Sticky scroll', 'Sticky'],
  ['minimap', 'Minimap', 'Map'],
  ['vim', 'Vim mode', 'Vim'],
  ['usageHints', 'Usages beside the names', 'Uses'],
];
const SIZES = [2, 4, 8];

const indentText = ({ insertSpaces, size }: EditorPlace): string => (insertSpaces ? `Spaces: ${size}` : `Tab Size: ${size}`);
const ENDS: Record<LineEnds, string> = { lf: 'LF', crlf: 'CRLF' };
const checked = (isOn: boolean, label: string): string => (isOn ? `✓ ${label}` : label);

type Props = {
  editor: RefObject<CodeEditorHandle | null>;
  place: EditorPlace | null;
  isEditing: boolean;
  settings: ReturnType<typeof useEditorPrefs>;
  ends: LineEnds;
  /** Saves the file with other line ends; null where the computer cannot, or for a file it has not. */
  onEnds: ((ends: LineEnds) => void) | null;
  /** Formats the text, or what is selected of it; null where the computer cannot. */
  onFormat: ((onlySelected: boolean) => void) | null;
  /** Why no language server has the file. */
  note?: string | null;
  menu: ToolsMenu | null;
  onMenu: (menu: ToolsMenu | null) => void;
};

/** The choices of one menu. */
function useOptions({ editor, place, isEditing, settings, ends, onEnds, onFormat, menu, onMenu }: Props): SheetOption[] {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    if (menu !== 'language') return;
    let isLeft = false;
    editor.current
      ?.languageNames()
      .then((all) => (isLeft ? undefined : setNames(all)))
      .catch(() => {});
    return () => {
      isLeft = true;
    };
  }, [menu, editor]);
  // One sheet gives its place to the next once it has slid away.
  const open = (next: ToolsMenu) => () => void setTimeout(() => onMenu(next), AFTER_SHEET_MS);
  const run = ([tool, label]: [EditorTool, string]): SheetOption => ({ label, onPress: () => editor.current?.tool(tool) });
  if (menu === 'language') return [{ label: checked(!place?.language, 'Plain text'), onPress: () => editor.current?.setLanguage(null) }, ...names.map((name) => ({ label: checked(name === place?.language, name), onPress: () => editor.current?.setLanguage(name) }))];
  if (menu === 'ends') return (['lf', 'crlf'] as const).map((each) => ({ label: checked(each === ends, ENDS[each]), hint: each === 'lf' ? 'macOS and Linux' : 'Windows', disabled: each === ends || !onEnds, onPress: () => onEnds?.(each) }));
  if (menu === 'indent') {
    const use = (insertSpaces: boolean): SheetOption[] => SIZES.map((size) => ({ label: checked(place?.insertSpaces === insertSpaces && place.size === size, `Indent using ${insertSpaces ? 'spaces' : 'tabs'}: ${size}`), onPress: () => editor.current?.setIndentation({ insertSpaces, size }, false) }));
    const convert = (insertSpaces: boolean): SheetOption => ({ label: `Convert indentation to ${insertSpaces ? 'spaces' : 'tabs'}`, disabled: !isEditing, onPress: () => editor.current?.setIndentation({ insertSpaces, size: place?.size ?? 2 }, true) });
    return [...use(true), ...use(false), convert(true), convert(false)];
  }
  return [
    ...(isEditing && onFormat ? [{ label: 'Format document', onPress: () => onFormat(false) }, ...(place?.selected ? [{ label: 'Format selection', onPress: () => onFormat(true) }] : [])] : []),
    ...(isEditing ? LINES.map(run) : []),
    ...FOLDS.map(run),
    { label: 'Indentation…', hint: place ? indentText(place) : undefined, onPress: open('indent') },
    { label: 'Line ends…', hint: ENDS[ends], onPress: open('ends') },
    { label: 'Language…', hint: place?.language ?? 'Plain text', onPress: open('language') },
    ...PREFS.filter(([name]) => settings.canHave(name)).map(([name, label]) => ({ label: checked(settings.prefs[name], label), hint: 'in every editor', onPress: () => settings.toggle(name) })),
  ];
}

const TITLES: Record<ToolsMenu, string> = { tools: 'Lines, folds and language', indent: 'Indentation', ends: 'Line ends of the file', language: 'Language' };

/** The sheet of the tools, with the choices of `menu`. */
export function EditorToolsSheet(props: Props) {
  const { menu, onMenu, note } = props;
  const options = useOptions(props);
  return <Sheet visible={menu !== null} title={menu ? TITLES[menu] : ''} options={options} footer={menu === 'tools' ? (note ?? undefined) : undefined} onClose={() => onMenu(null)} />;
}

function Word({ label, onPress, isOn }: { label: string; onPress?: () => void; isOn?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} hitSlop={4} style={({ pressed }) => [styles.word, pressed && styles.pressed]} accessibilityRole={onPress ? 'button' : undefined} accessibilityState={isOn === undefined ? undefined : { selected: isOn }}>
      <Text style={[styles.text, isOn && styles.on]}>{label}</Text>
    </Pressable>
  );
}

/** The line under the text, as the desktop's status bar. */
export function EditorStatusLine({ place, settings, ends, onMenu }: Pick<Props, 'place' | 'settings' | 'ends' | 'onMenu'>) {
  if (!place) return null;
  const { line, column, selected, vim, language } = place;
  return (
    <ScrollView horizontal style={styles.line} contentContainerStyle={styles.words} showsHorizontalScrollIndicator={false}>
      {vim ? <Word label={vim} /> : null}
      {PREFS.filter(([name]) => settings.canHave(name)).map(([name, , short]) => (
        <Word key={name} label={short} isOn={settings.prefs[name]} onPress={() => settings.toggle(name)} />
      ))}
      <View style={styles.room} />
      <Word label={`Ln ${line}, Col ${column}${selected ? ` (${selected} selected)` : ''}`} />
      <Word label={indentText(place)} onPress={() => onMenu('indent')} />
      <Word label={ENDS[ends]} onPress={() => onMenu('ends')} />
      <Word label={language ?? 'Plain text'} onPress={() => onMenu('language')} />
    </ScrollView>
  );
}

/** Told of a file whose text is not saved yet: its line ends are changed in the file itself. */
export const saveFirst = () => Alert.alert('Save the file first', 'Its line ends are changed in the file as it is saved.');

const styles = StyleSheet.create({
  line: { flexGrow: 0, flexShrink: 0, backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  words: { flexGrow: 1, alignItems: 'center', paddingHorizontal: spacing.sm },
  word: { height: 26, justifyContent: 'center', paddingHorizontal: spacing.sm },
  pressed: { backgroundColor: colors.raised },
  text: { color: colors.textDim, fontSize: 11, fontFamily: mono },
  on: { color: colors.accent },
  room: { flexGrow: 1 },
});
