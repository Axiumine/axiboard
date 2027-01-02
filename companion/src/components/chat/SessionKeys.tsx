// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { typeKeys } from '@axiboard/shared/chat/answer-keys';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { ConnectionError } from '@/remote/client';
import { request } from '@/store/connection';
import { colors, spacing } from '@/theme';

/** Types the keys of an answer into the prompt the session waits on. */
export type TypeAnswer = (keys: string[]) => Promise<void>;

/** Null: the prompt is answered in the terminal only. */
export const SessionKeysContext = createContext<TypeAnswer | null>(null);

const UNREACHED = 'the computer cannot be reached. Look at the terminal before you try again.';
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** For a session of Claude Code: the keys are those of its prompts. */
export function useSessionKeys(sessionId: string | null, cli: string | undefined): TypeAnswer | null {
  return useMemo(() => {
    if (!sessionId || cli !== 'Claude') return null;
    return (keys) => typeKeys(keys, (data) => request('terminal-input', [sessionId, data]), pause);
  }, [sessionId, cli]);
}

/** An answer on its way: `sent` once it left, back to false with why it `failed`. */
export function useSendAnswer(): { sent: boolean; failed: string | null; send: (keys: string[]) => void } {
  const type = useContext(SessionKeysContext);
  const [sent, setSent] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const send = useCallback(
    (keys: string[]) => {
      setSent(true);
      setFailed(null);
      type?.(keys).catch((err: unknown) => {
        setSent(false);
        setFailed(err instanceof Error && !(err instanceof ConnectionError) ? err.message : UNREACHED);
      });
    },
    [type],
  );
  return { sent, failed, send };
}

export function NotSent({ why }: { why: string }) {
  return (
    <Text style={styles.failed} accessibilityLiveRegion="polite">
      Not sent: {why}
    </Text>
  );
}

/** Where an answer is written by hand. */
export function AnswerField({ label, placeholder, value, onChange, disabled = false, tall = false }: { label: string; placeholder: string; value: string; onChange: (text: string) => void; disabled?: boolean; tall?: boolean }) {
  return <VoiceInput style={[styles.field, tall && styles.tall]} value={value} onChangeText={onChange} editable={!disabled} multiline autoFocus={tall} placeholder={placeholder} placeholderTextColor={colors.textFaint} accessibilityLabel={label} />;
}

const styles = StyleSheet.create({
  field: {
    minHeight: 40,
    maxHeight: 160,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: 6,
    color: colors.text,
    fontSize: 15,
    lineHeight: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
    backgroundColor: 'rgba(255,255,255,0.06)',
    textAlignVertical: 'top',
  },
  tall: { minHeight: 80 },
  failed: { color: colors.attention, fontSize: 13, lineHeight: 17 },
});
