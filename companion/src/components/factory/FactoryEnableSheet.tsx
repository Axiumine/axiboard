// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';

import { ErrorText, PrimaryButton } from '@/components/form';
import { DialogButton, DialogFrame, useDialogSpace } from '@/components/notifications/DialogFrame';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { typedFirst } from '@/layout/sheet';
import { TYPED_LABEL } from '@axiboard/shared/factory-consent-text';
import { chrome, colors, spacing } from '@/theme';

/** How long (ms) a dialog that packed itself is held at its top, while Android scrolls to the field in use. */
const HOLD_TOP_MS = 700;

/** A button of the sheet: what it says, what it does, and, while it cannot be pressed, why. */
export type AgreeAction = { label: string; onPress: () => void; disabled?: boolean; hint?: string | null; busy?: boolean };

/** The project's name, typed to agree: the engine checks it again. */
export type AgreeTyped = { name: string; value: string; onChange: (text: string) => void };

function Points({ points }: { points: readonly string[] }) {
  return (
    <View style={styles.points}>
      {points.map((point) => (
        <Text key={point} style={styles.point}>
          {'•  '}
          {point}
        </Text>
      ))}
    </View>
  );
}

/**
 * What the user agrees to before something runs, goes on alone or merges: an introduction and its points (the desktop's consent
 * dialogs say the same, word for word), then, for the two consents that weaken a safeguard and for L3, the project's name to type.
 * The engine's refusal is shown under the text as the engine wrote it. `closeLabel` is Cancel, or Close once there is nothing to apply.
 */
export function FactoryEnableSheet(props: SheetProps) {
  const { title, closeLabel = 'Cancel', onClose } = props;
  return (
    <DialogFrame title={title} onClose={onClose} actions={<DialogButton label={closeLabel} onPress={onClose} />}>
      <Body {...props} />
    </DialogFrame>
  );
}

type SheetProps = {
  title: string;
  intro: string;
  points: readonly string[];
  extras?: readonly { title: string; points: readonly string[] }[];
  typed?: AgreeTyped | undefined;
  error: string | null;
  actions: readonly AgreeAction[];
  closeLabel?: string;
  onClose: () => void;
};

/**
 * What the dialog shows. With the keyboard taking much of the window (a phone held sideways, or a short one) and a name to type, the
 * name and the buttons come first, the text they agree to after them: the field in use and its buttons stay in sight, the text scrolls.
 */
function Body({ intro, points, extras = [], typed, error, actions }: SheetProps) {
  const tight = typedFirst(useDialogSpace()) && !!typed;
  // The name and the buttons come to the top as the dialog packs: it shows its top again, not where they were scrolled to. Android
  // scrolls to the field in use for a moment after, as the keyboard comes up, to where the field was before it moved: the dialog is
  // held at its top for that moment, until the user takes the scroll over.
  const body = useRef<ScrollViewInstance>(null);
  const heldUntil = useRef(0);
  useEffect(() => {
    heldUntil.current = Date.now() + HOLD_TOP_MS;
    body.current?.scrollTo({ y: 0, animated: false });
  }, [tight]);
  const hold = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (event.nativeEvent.contentOffset.y > 0 && Date.now() < heldUntil.current) body.current?.scrollTo({ y: 0, animated: false });
  };
  const text = (
    <>
      <Text style={styles.intro}>{intro}</Text>
      <Points points={points} />
      {extras.map((extra) => (
        <View key={extra.title}>
          <Text style={styles.intro}>{extra.title}</Text>
          <Points points={extra.points} />
        </View>
      ))}
    </>
  );
  const field = typed ? (
    <View style={[styles.typed, tight && styles.grow]}>
      <Text style={styles.intro}>
        {TYPED_LABEL}: <Text style={styles.name}>{typed.name}</Text>
      </Text>
      <VoiceInput disableFullscreenUI value={typed.value} onChangeText={typed.onChange} autoCapitalize="none" autoCorrect={false} spellCheck={false} placeholder={typed.name} placeholderTextColor={chrome.input.placeholder} style={styles.input} accessibilityLabel="Project name" />
    </View>
  ) : null;
  const buttons = actions.map((action) => (
    <View key={action.label}>
      <PrimaryButton compact={tight} label={action.label} disabled={action.disabled} busy={action.busy} onPress={action.onPress} />
      {action.hint ? <Text style={styles.hint}>{action.hint}</Text> : null}
    </View>
  ));
  return (
    <ScrollView
      ref={body}
      style={styles.body}
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16}
      onScroll={hold}
      onScrollBeginDrag={() => {
        heldUntil.current = 0;
      }}
    >
      {tight ? null : text}
      {/* The field keeps its place in the tree whether the dialog is packed or not: a field that moves is mounted again and loses its focus. */}
      <View style={tight ? styles.row : undefined}>
        {field}
        {tight ? <View style={styles.buttons}>{buttons}</View> : null}
      </View>
      <ErrorText>{error}</ErrorText>
      {tight ? text : buttons}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { flexGrow: 0 },
  intro: { color: colors.textDim, fontSize: 15, lineHeight: 20, marginTop: spacing.sm },
  points: { gap: spacing.xs, marginTop: spacing.xs },
  point: { color: colors.text, fontSize: 15, lineHeight: 20 },
  typed: { marginTop: spacing.md },
  grow: { flex: 1, marginTop: 0 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  buttons: { gap: spacing.xs },
  name: { color: colors.text, fontWeight: '600' },
  input: { color: chrome.input.text, backgroundColor: chrome.input.background, borderRadius: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 15, marginTop: spacing.sm, ...chrome.input.frame },
  hint: { color: colors.textFaint, fontSize: 12, lineHeight: 17, marginTop: spacing.xs },
});
