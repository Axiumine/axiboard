// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput } from 'react-native';

import { typeKeys } from '@axiboard/shared/chat/answer-keys';
import { request } from '@/store/connection';
import { colors, spacing } from '@/theme';

/** Types the keys of an answer into the prompt the session waits on. */
export type TypeAnswer = (keys: string[]) => Promise<void>;

/** Null: the prompt is answered in the terminal only. */
export const SessionKeysContext = createContext<TypeAnswer | null>(null);

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** For a session of Claude Code: the keys are those of its prompts. */
export function useSessionKeys(sessionId: string | null, cli: string | undefined): TypeAnswer | null {
  return useMemo(() => {
    if (!sessionId || cli !== 'Claude') return null;
    return (keys) => typeKeys(keys, (data) => request('terminal-input', [sessionId, data]), pause);
  }, [sessionId, cli]);
}

/** An answer on its way: `sent` once it left, back to false with `failed` when the computer was not reached. */
export function useSendAnswer(): { sent: boolean; failed: boolean; send: (keys: string[]) => void } {
  const type = useContext(SessionKeysContext);
  const [state, setState] = useState<'open' | 'sent' | 'failed'>('open');
  const send = useCallback((keys: string[]) => {
    setState('sent');
    type?.(keys).catch(() => setState('failed'));
  }, [type]);
  return { sent: state === 'sent', failed: state === 'failed', send };
}

export function NotSent() {
  return <Text style={styles.failed} accessibilityLiveRegion="polite">Not sent: the computer cannot be reached. Look at the terminal before you try again.</Text>;
}

/** Where an answer is written by hand. */
export function AnswerField({ label, placeholder, value, onChange, disabled = false, tall = false }: {
  label: string; placeholder: string; value: string; onChange: (text: string) => void; disabled?: boolean; tall?: boolean;
}) {
  return (
    <TextInput
      style={[styles.field, tall && styles.tall]}
      value={value}
      onChangeText={onChange}
      editable={!disabled}
      multiline
      autoFocus={tall}
      placeholder={placeholder}
      placeholderTextColor={colors.textFaint}
      accessibilityLabel={label}
    />
  );
}

const styles = StyleSheet.create({
  field: {
    minHeight: 40, maxHeight: 160, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm, borderRadius: 8, color: colors.text, fontSize: 14, lineHeight: 20,
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.06)', textAlignVertical: 'top',
  },
  tall: { minHeight: 80 },
  failed: { color: colors.attention, fontSize: 12.5, lineHeight: 17 },
});
