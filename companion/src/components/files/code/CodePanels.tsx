// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';

import type { CodeIntel, CodePanel } from '@/components/files/code/useCodeIntel';
import { Sheet, type SheetOption } from '@/components/Sheet';
import { TextPrompt } from '@/components/TextPrompt';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import type { CodePlaces, CodeProblem } from '@axiboard/shared/remote/dto-code';

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });
/** The most symbols listed at once: the filter finds the rest. */
const MAX_LISTED = 200;

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const elsewhere = (n: number) => `${count(n, 'place')} outside the project`;
/** The desktop's key beside a command, on a computer. */
const WEIGHT: Record<CodeProblem['severity'], number> = { error: 0, warning: 1, info: 2, hint: 3 };
const key = (text: string, keys: string) => (ON_COMPUTER ? [text, keys].filter(Boolean).join(' · ') : text) || undefined;

function definitionHint({ places, outside }: CodePlaces): string {
  if (places.length === 1 && !outside) return places[0]!.relativePath;
  if (!places.length) return outside ? 'Outside the project' : 'Not found';
  return count(places.length + outside, 'place');
}

/** The rows of a name's sheet. */
function symbolOptions(code: CodeIntel, { at, answer }: Extract<CodePanel, { kind: 'symbol' }>): SheetOption[] {
  const { definitions, usages, canRename } = answer ?? {};
  const options: SheetOption[] = [];
  if (definitions) options.push({ label: 'Go to definition', hint: key(definitionHint(definitions), 'F12'), disabled: !definitions.places.length, stay: true, onPress: () => code.places('Definition', definitions) });
  if (usages) {
    const total = usages.places.length + usages.outside;
    options.push({ label: 'Find usages', hint: key(count(total, 'usage'), 'Shift+F12'), disabled: !total, stay: true, onPress: () => code.places(`Usages of ${at.word}`, usages) });
  }
  if (code.canRelate) {
    options.push({ label: 'Go to implementation', hint: key('', 'Cmd/Ctrl+F12'), stay: true, onPress: () => void code.run('implementations', at) });
    options.push({ label: 'Go to type declaration', stay: true, onPress: () => void code.run('type', at) });
    options.push({ label: 'Go to what it implements', stay: true, onPress: () => void code.run('supers', at) });
  }
  if (canRename) options.push({ label: 'Rename symbol…', hint: key('', 'F2'), onPress: () => code.startRename(at) });
  options.push({ label: 'Go to symbol…', hint: key('', 'Cmd/Ctrl+Shift+O'), stay: true, onPress: () => void code.run('symbols') });
  return options;
}

function placeOptions(code: CodeIntel, found: CodePlaces): SheetOption[] {
  return found.places.map((place) => ({ label: place.text || place.relativePath, hint: `${place.relativePath}:${place.line + 1}`, onPress: () => code.open(place) }));
}

/** What the language server found, the worst first, each leading to its place. */
function problemOptions(code: CodeIntel, problems: CodeProblem[]): SheetOption[] {
  const sorted = [...problems].sort((a, b) => WEIGHT[a.severity] - WEIGHT[b.severity] || a.start.line - b.start.line);
  return sorted.slice(0, MAX_LISTED).map(({ message, severity, source, start }) => ({
    label: message,
    hint: [severity, `line ${start.line + 1}`, source].filter(Boolean).join(' · '),
    onPress: () => {
      code.close();
      code.goTo(start.line, start.character);
    },
  }));
}

/** What the server says of the name: its first line as code, the rest under it. */
function Hover({ panel }: { panel: Extract<CodePanel, { kind: 'symbol' }> }) {
  const [first = '', ...rest] = (panel.answer?.hover ?? '').split('\n');
  const words = rest.join('\n').trim();
  return (
    <View style={styles.hover}>
      <Text style={styles.signature} numberOfLines={3}>
        {first || panel.at.word}
      </Text>
      {words ? (
        <Text style={styles.words} numberOfLines={6}>
          {words}
        </Text>
      ) : null}
      {panel.answer ? null : <ActivityIndicator color={colors.accent} accessibilityLabel="Asking the computer" />}
      {panel.answer?.note ? <Text style={styles.note}>{panel.answer.note}</Text> : null}
    </View>
  );
}

function Symbols({ code, panel }: { code: CodeIntel; panel: Extract<CodePanel, { kind: 'symbols' }> }) {
  const [filter, setFilter] = useState('');
  const wanted = filter.trim().toLowerCase();
  const options = panel.symbols
    .filter((symbol) => symbol.name.toLowerCase().includes(wanted))
    .slice(0, MAX_LISTED)
    .map((symbol) => ({
      label: `${'  '.repeat(wanted ? 0 : Math.min(symbol.depth, 6))}${symbol.name}`,
      hint: `${symbol.kind} · line ${symbol.line + 1}`,
      onPress: () => {
        code.close();
        code.goToLine(symbol.line + 1);
      },
    }));
  return (
    <Sheet visible title="Go to symbol" options={options} onClose={code.close}>
      <VoiceInput value={filter} onChangeText={setFilter} autoFocus={ON_COMPUTER} autoCapitalize="none" autoCorrect={false} placeholder="Filter symbols" placeholderTextColor={colors.textFaint} accessibilityLabel="Filter symbols" style={styles.filter} />
    </Sheet>
  );
}

/** The files a rename changes, asked about before it is made. */
function Files({ code, panel }: { code: CodeIntel; panel: Extract<CodePanel, { kind: 'files' }> }) {
  const { files = [], outside = [], moves = [] } = panel.answer;
  const title = `Rename to "${panel.name}" in ${count(files.length + outside.length, 'file')}?`;
  return (
    <Sheet visible title={title} onClose={code.close} options={[{ label: 'Rename', hint: 'The files are changed on the computer.', stay: true, onPress: () => void code.rename(panel.at, panel.name, panel.answer.token) }]}>
      {files.map((file) => (
        <Text key={`${file.root}/${file.relativePath}`} style={styles.file}>
          {file.relativePath} · {count(file.edits, 'change')}
        </Text>
      ))}
      {outside.length ? <Text style={styles.warning}>Outside the folders of the projects:</Text> : null}
      {outside.map((file) => (
        <Text key={file.path} style={styles.file}>
          {file.path} · {count(file.edits, 'change')}
        </Text>
      ))}
      {moves.length ? <Text style={styles.warning}>These files take another name:</Text> : null}
      {moves.map(({ from, to }) => (
        <Text key={from} style={styles.file}>
          {from} → {to}
        </Text>
      ))}
    </Sheet>
  );
}

/** Whatever useCodeIntel has over the editor. */
export function CodePanels({ code, problems }: { code: CodeIntel; problems: CodeProblem[] }) {
  const { panel, close } = code;
  if (!panel) return null;
  switch (panel.kind) {
    case 'symbol':
      return (
        <Sheet visible options={symbolOptions(code, panel)} onClose={close}>
          <Hover panel={panel} />
        </Sheet>
      );
    case 'places':
      return <Sheet visible title={panel.title} options={placeOptions(code, panel.found)} onClose={close} footer={panel.found.outside ? elsewhere(panel.found.outside) : undefined} />;
    case 'symbols':
      return <Symbols code={code} panel={panel} />;
    case 'problems':
      return <Sheet visible title={problems.length ? 'Problems' : 'No problems'} options={problemOptions(code, problems)} onClose={close} />;
    case 'files':
      return <Files code={code} panel={panel} />;
    case 'message':
      return <Sheet visible title={panel.title} footer={panel.text} onClose={close} closeLabel="Close" />;
    case 'line':
      return <TextPrompt visible title="Go to line" placeholder="Line number" confirm="Go" canSubmit={(value) => Number(value) >= 1} onSubmit={(value) => code.goToLine(Number(value))} onClose={close} />;
    case 'rename':
      return <TextPrompt visible title={`Rename ${panel.at.word}`} initialValue={panel.at.word} autoCapitalize="none" confirm="Next" onSubmit={(value) => void code.rename(panel.at, value)} onClose={close} />;
  }
}

const styles = StyleSheet.create({
  hover: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.sm },
  signature: { color: colors.text, fontFamily: mono, fontSize: 15, fontWeight: '600' },
  words: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  note: { color: colors.attention, fontSize: 13, lineHeight: 18 },
  filter: { color: colors.text, fontSize: 15, marginHorizontal: spacing.lg, marginBottom: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: 6, paddingHorizontal: spacing.md, paddingVertical: 10 },
  warning: { color: colors.attention, fontSize: 13, paddingHorizontal: spacing.xl, paddingTop: spacing.sm },
  file: { color: colors.textDim, fontSize: 13, fontFamily: mono, paddingHorizontal: spacing.xl, paddingVertical: spacing.xs },
});
