// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A shortcut, recorded in Axiboard Remote as the desktop records one.

import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { setRecording } from '@/agents/actions/recording';
import { colors, spacing } from '@/theme';
import { keysOf, showKeys } from '@axiboard/shared/agents-actions-keys';

/** The keys are those of this computer's keyboard: what cannot be taken differs on a Mac, as on the desktop. */
export const useKeysOnMac = (_keys: string): boolean => /Mac/.test(navigator.platform);

/** Reads the next combination. Escape, or leaving the window, ends it. */
function useRecorder(on: boolean, pressed: (keys: string) => void, cancel: () => void): void {
  const heard = useRef({ pressed, cancel });
  useEffect(() => {
    heard.current = { pressed, cancel };
  });
  useEffect(() => {
    if (!on) return;
    const hear = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === 'Escape') return heard.current.cancel();
      const keys = event.repeat ? null : keysOf(event);
      if (keys) heard.current.pressed(keys);
    };
    const leave = () => heard.current.cancel();
    setRecording(true);
    window.addEventListener('keydown', hear, true);
    window.addEventListener('blur', leave);
    return () => {
      setRecording(false);
      window.removeEventListener('keydown', hear, true);
      window.removeEventListener('blur', leave);
    };
  }, [on]);
}

function Button({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.button} accessibilityRole="button">
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

/** `isMac`: they are the keys of another computer, which may be of another kind. */
export function ShortcutField({ keys, onChange, isMac }: { keys: string; onChange: (keys: string) => void; isMac?: boolean }) {
  const [on, setOn] = useState(false);
  const ofMac = useKeysOnMac(keys);
  useRecorder(
    on,
    (next) => {
      setOn(false);
      onChange(next);
    },
    () => setOn(false),
  );
  return (
    <View style={styles.row}>
      <Text style={keys && !on ? styles.keys : styles.none} accessibilityLiveRegion="polite">
        {on ? 'Press the keys…' : keys ? showKeys(keys, isMac ?? ofMac) : 'Not set'}
      </Text>
      {on ? (
        <Button label="Cancel" onPress={() => setOn(false)} />
      ) : (
        <>
          <Button label={keys ? 'Change' : 'Set'} onPress={() => setOn(true)} />
          {keys ? <Button label="Remove" onPress={() => onChange('')} /> : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md },
  keys: { color: colors.text, fontSize: 15 },
  none: { color: colors.textFaint, fontSize: 15 },
  button: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  link: { color: colors.accent, fontSize: 15 },
});
