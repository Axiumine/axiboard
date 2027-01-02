// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Chips, ErrorText, Field, Hint, Label, PrimaryButton } from '@/components/form';
import { HeaderButton } from '@/components/HeaderButton';
import { Sheet } from '@/components/Sheet';
import { cancelImprovePrompt, improvePrompt } from '@/prompt-improver/queries';
import { colors, spacing } from '@/theme';
import { engineOf } from '@axiboard/shared/prompt-improver-button';
import { checkPrompt, cliLabel, type ImproverMode, type PromptImproverSettings } from '@axiboard/shared/prompt-improver-model';

const CONTEXTS: readonly { key: ImproverMode; label: string }[] = [
  { key: 'recent', label: 'Prompt and the last turns' },
  { key: 'none', label: 'Prompt only' },
];

type Rewrite = { text: string; engine: string; ms: number };
type Props = {
  sessionId: string;
  /** The session's CLI. */
  runtime: string;
  settings: PromptImproverSettings;
  /** What the field holds. */
  text: string;
  /** Takes the rewrite, as it was corrected, to the field. */
  onUse: (improved: string) => void;
  onClose: () => void;
  /** Opens it in a window of its own; null where there are none. */
  onWindow: (() => void) | null;
};

/** One run at a time; leaving stops it, as its answer would have nowhere to go. */
function useRuns({ sessionId, runtime, settings }: Pick<Props, 'sessionId' | 'runtime' | 'settings'>) {
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [rewrite, setRewrite] = useState<Rewrite | null>(null);
  const isOpen = useRef(true);
  const going = useRef(false);

  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
      if (going.current) cancelImprovePrompt(sessionId);
    };
  }, [sessionId]);

  const run = async (prompt: string, mode: ImproverMode) => {
    const check = checkPrompt(prompt);
    setError(check.error ?? '');
    if (!check.ok) return;
    setRewrite(null);
    setRunning(true);
    going.current = true;
    const answer = await improvePrompt(sessionId, prompt, { mode, runtime }, settings).catch((err: unknown) => ({ ok: false, error: err instanceof Error ? err.message : String(err) }) as Awaited<ReturnType<typeof improvePrompt>>);
    going.current = false;
    if (!isOpen.current) return;
    setRunning(false);
    if (answer.ok && answer.text) setRewrite({ text: answer.text, engine: cliLabel(answer.engine ?? engineOf(settings, runtime)), ms: answer.ms ?? 0 });
    else if (!answer.cancelled) setError(answer.error || 'The prompt could not be improved.');
  };
  return { running, error, rewrite, setRewrite, run, stop: () => cancelImprovePrompt(sessionId) };
}

/** A second way on, beside the main button. */
function Other({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.other, pressed && styles.pressed]} accessibilityRole="button">
      <Text style={styles.otherText}>{label}</Text>
    </Pressable>
  );
}

/**
 * The desktop's "Improve prompt" window: the prompt, to correct, and the context it is rewritten with; then the rewrite,
 * to correct too, with the original under it, to take, to copy or to ask for once more. Nothing is ever sent.
 */
export function ImproveBody({ sessionId, runtime, settings, text, onUse }: Omit<Props, 'onClose' | 'onWindow'>) {
  const { running, error, rewrite, setRewrite, run, stop } = useRuns({ sessionId, runtime, settings });
  const [source, setSource] = useState(text);
  const [mode, setMode] = useState<ImproverMode>(settings.context);
  const [compared, setCompared] = useState(false);
  const [copied, setCopied] = useState(false);

  const ask = (
    <>
      <Label>{`Prompt for ${cliLabel(runtime)}`}</Label>
      <Field value={source} onChangeText={setSource} editable={!running} multiline accessibilityLabel="Prompt" autoCapitalize="sentences" style={styles.prompt} />
      <Label>Context</Label>
      <Chips items={CONTEXTS} selected={mode} onSelect={(key) => (running ? undefined : setMode(key))} />
      <Hint>{`${cliLabel(engineOf(settings, runtime))} on the computer rewrites it with your subscription, out of sight.`}</Hint>
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label="Improve" busyLabel="Improving…" busy={running} disabled={!source.trim()} onPress={() => void run(source, mode)} />
      {running ? <Other label="Stop" onPress={stop} /> : null}
    </>
  );

  const again = () => {
    setCopied(false);
    void run(source, mode);
  };
  const result = (found: Rewrite) => (
    <>
      <Label>{`Improved prompt · ${found.engine} · ${(found.ms / 1000).toFixed(1)} s`}</Label>
      <Field
        value={found.text}
        onChangeText={(next) => {
          setRewrite({ ...found, text: next });
          setCopied(false);
        }}
        multiline
        accessibilityLabel="Improved prompt"
        autoCapitalize="sentences"
        style={styles.prompt}
      />
      <Pressable onPress={() => setCompared(!compared)} style={styles.fold} accessibilityRole="button" accessibilityState={{ expanded: compared }}>
        <Text style={styles.foldText}>{compared ? 'Hide the original prompt' : 'Original prompt'}</Text>
      </Pressable>
      {compared ? (
        <Text style={styles.original} selectable>
          {source}
        </Text>
      ) : null}
      <Hint>It takes the place of your text. Nothing is sent: check it in the field, then press Send.</Hint>
      <PrimaryButton label="Replace" disabled={!found.text.trim()} onPress={() => onUse(found.text)} />
      <View style={styles.others}>
        <Other label="Try again" onPress={again} />
        <Other
          label={copied ? 'Copied' : 'Copy'}
          onPress={() => {
            Clipboard.setStringAsync(found.text).then(
              () => setCopied(true),
              () => {},
            );
          }}
        />
      </View>
    </>
  );

  return <View style={styles.body}>{rewrite ? result(rewrite) : ask}</View>;
}

/** It over the composer whose text it corrects. */
export function ImproveDialog({ onUse, onClose, onWindow, ...of }: Props) {
  const use = (improved: string) => {
    onClose();
    onUse(improved);
  };
  return (
    <Sheet visible title="Improve prompt" onClose={onClose}>
      {onWindow ? (
        <View style={styles.tools}>
          <HeaderButton icon="open-outline" accessibilityLabel="Open in a window of its own" onPress={onWindow} />
        </View>
      ) : null}
      <ImproveBody {...of} onUse={use} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: spacing.xl, paddingBottom: spacing.md, gap: spacing.sm },
  tools: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: spacing.xl },
  prompt: { minHeight: 132, maxHeight: 280 },
  fold: { minHeight: 44, justifyContent: 'center' },
  foldText: { color: colors.accent, fontSize: 15 },
  original: { color: colors.textDim, fontSize: 13, lineHeight: 19, padding: spacing.md, borderRadius: 10, backgroundColor: colors.surface },
  others: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  other: { flexGrow: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, paddingHorizontal: spacing.md, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  otherText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  pressed: { opacity: 0.7 },
});
