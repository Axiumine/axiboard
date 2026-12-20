// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ErrorText, PrimaryButton } from '@/components/form';
import { DialogButton, DialogFrame } from '@/components/notifications/DialogFrame';
import { TYPED_LABEL } from '@axiboard/shared/factory-consent-text';
import { chrome, colors, spacing } from '@/theme';

/** A button of the sheet: what it says, what it does, and, while it cannot be pressed, why. */
export type AgreeAction = { label: string; onPress: () => void; disabled?: boolean; hint?: string | null; busy?: boolean };

/** The project's name, typed to agree: the engine checks it again. */
export type AgreeTyped = { name: string; value: string; onChange: (text: string) => void };

function Points({ points }: { points: readonly string[] }) {
  return (
    <View style={styles.points}>
      {points.map((point) => <Text key={point} style={styles.point}>{'•  '}{point}</Text>)}
    </View>
  );
}

/**
 * What the user agrees to before something runs, goes on alone or merges: an introduction and its points (the desktop's consent
 * dialogs say the same, word for word), then, for the two consents that weaken a safeguard and for L3, the project's name to type.
 * The engine's refusal is shown under the text as the engine wrote it. `closeLabel` is Cancel, or Close once there is nothing to apply.
 */
export function FactoryEnableSheet({ title, intro, points, extras = [], typed, error, actions, closeLabel = 'Cancel', onClose }: {
  title: string;
  intro: string;
  points: readonly string[];
  extras?: readonly { title: string; points: readonly string[] }[];
  typed?: AgreeTyped | undefined;
  error: string | null;
  actions: readonly AgreeAction[];
  closeLabel?: string;
  onClose: () => void;
}) {
  return (
    <DialogFrame title={title} onClose={onClose} actions={<DialogButton label={closeLabel} onPress={onClose} />}>
      <ScrollView style={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={styles.intro}>{intro}</Text>
        <Points points={points} />
        {extras.map((extra) => (
          <View key={extra.title}>
            <Text style={styles.intro}>{extra.title}</Text>
            <Points points={extra.points} />
          </View>
        ))}
        {typed ? (
          <View style={styles.typed}>
            <Text style={styles.intro}>{TYPED_LABEL}: <Text style={styles.name}>{typed.name}</Text></Text>
            <TextInput
              disableFullscreenUI value={typed.value} onChangeText={typed.onChange} autoCapitalize="none" autoCorrect={false} spellCheck={false} placeholder={typed.name}
              placeholderTextColor={chrome.input.placeholder} style={styles.input} accessibilityLabel="Project name"
            />
          </View>
        ) : null}
        <ErrorText>{error}</ErrorText>
        {actions.map((action) => (
          <View key={action.label}>
            <PrimaryButton label={action.label} disabled={action.disabled} busy={action.busy} onPress={action.onPress} />
            {action.hint ? <Text style={styles.hint}>{action.hint}</Text> : null}
          </View>
        ))}
      </ScrollView>
    </DialogFrame>
  );
}

const styles = StyleSheet.create({
  body: { flexGrow: 0 },
  intro: { color: colors.textDim, fontSize: 14, lineHeight: 20, marginTop: spacing.sm },
  points: { gap: spacing.xs, marginTop: spacing.xs },
  point: { color: colors.text, fontSize: 14, lineHeight: 20 },
  typed: { marginTop: spacing.md },
  name: { color: colors.text, fontWeight: '600' },
  input: { color: chrome.input.text, backgroundColor: chrome.input.background, borderRadius: 8, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 15, marginTop: spacing.sm, ...chrome.input.frame },
  hint: { color: colors.textFaint, fontSize: 12, lineHeight: 17, marginTop: spacing.xs },
});
