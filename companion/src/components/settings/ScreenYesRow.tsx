// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text } from 'react-native';

import { SettingRow } from '@/components/settings/found';
import { letPhoneIn } from '@/screen-yes/let-in';
import { readScreenYesAgain, useScreenYes } from '@/screen-yes/queries';
import { COMPUTER } from '@/settings/rows';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });
const LET_IN = 'Let this phone say yes…';
const IS_IN = 'This phone may say yes. To take that away: on the Mac, Settings › Features.';
const NOT_SET = 'Set a fingerprint or a face in the settings of this phone first.';

/**
 * Lets this phone say yes to the screen of the Mac in use: the code that the
 * phone and the Mac must both show, while an administrator answers there.
 * Nothing where the phone cannot sign, or the computer takes no such yes.
 */
export function ScreenYesRow() {
  const { can, isSet } = useScreenYes();
  const desktop = useConnection((s) => s.desktop);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  if (!desktop || can === 'nothing') return null;

  const letIn = async () => {
    setBusy(true);
    try {
      await letPhoneIn(desktop.desktopKey, setCode);
    } catch (err) {
      Alert.alert('This phone was not let in', (err as Error).message);
    } finally {
      setCode(null);
      setBusy(false);
      await readScreenYesAgain();
    }
  };

  return (
    <SettingRow id="screen-yes" style={styles.card}>
      <Text style={styles.label}>{COMPUTER.screenYes}</Text>
      <Text style={styles.help}>{COMPUTER.screenYesHelp}</Text>
      {code ? (
        <>
          <Text style={styles.code} accessibilityLabel={`Code ${code}`}>
            {code}
          </Text>
          <Text style={styles.help}>{`${desktop.name} now asks for an administrator. Compare the whole code: if a single letter is different there, cancel.`}</Text>
        </>
      ) : null}
      {can === 'sign' ? <Text style={styles.help}>{IS_IN}</Text> : null}
      {can === 'ask' && !isSet ? <Text style={styles.help}>{NOT_SET}</Text> : null}
      {can === 'ask' && isSet && !code ? (
        <Pressable onPress={() => void letIn()} disabled={busy} style={[styles.button, busy && styles.busy]} accessibilityRole="button">
          <Text style={styles.buttonText}>{LET_IN}</Text>
        </Pressable>
      ) : null}
    </SettingRow>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 10, padding: spacing.md, gap: spacing.sm },
  label: { color: colors.text, fontSize: 15 },
  help: { color: colors.textDim, fontSize: 12 },
  code: { color: colors.text, fontFamily: mono, fontSize: 22, fontWeight: '600', textAlign: 'center' },
  button: { backgroundColor: colors.raised, borderRadius: 10, paddingVertical: spacing.md, alignItems: 'center' },
  busy: { opacity: 0.45 },
  buttonText: { color: colors.text, fontSize: 15, fontWeight: '600' },
});
