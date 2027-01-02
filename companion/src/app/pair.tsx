// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { homeHref } from '@/needs/home';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { TryDemo } from '@/components/demo/TryDemo';
import { RoutePicker } from '@/components/RoutePicker';
import type { RouteName } from '@/remote/client';
import { parsePairingLink, pastedLink, type PairingPayload } from '@/remote/pairing';
import { prepareQrReader } from '@/shell/qr-reader';
import { shell } from '@/shell/shell';
import { DEVICE, ON_COMPUTER } from '@/shell/words';
import { useConnection } from '@/store/connection';
import { canLeaveComputer, leaveScreens } from '@/store/switch-computer';
import { chrome, colors, spacing } from '@/theme';

/** What React Native knows of the model: Android's own name of it; on iOS only which of the two it is. */
function modelName(): string | undefined {
  if (Platform.OS === 'android') return Platform.constants.Model?.trim();
  if (Platform.OS === 'ios') return Platform.isPad ? 'iPad' : 'iPhone';
  return undefined;
}

// A computer says its own name; a phone proposes its model's, which the user may change.
const defaultName = (): string => shell?.deviceName || modelName() || 'Device';

function readLink(text: string): { payload: PairingPayload | null; error: string } {
  try {
    return { payload: parsePairingLink(text), error: '' };
  } catch (err: any) {
    return { payload: null, error: err.message };
  }
}

/**
 * Pair with Axiboard on a computer: scan the QR code from its Mobile app
 * access dialog, or from Phone access in Axiboard Server (or paste the link),
 * then confirm. A
 * axiboard://pair link opened from outside lands here too. On a computer the
 * link comes first: the code's screen and this one are seldom side by side.
 */
export default function PairScreen() {
  const params = useLocalSearchParams<{ d?: string }>();
  const pair = useConnection((s) => s.pair);
  const [permission, requestPermission] = useCameraPermissions();
  // On a computer the app has the permission from the start: the camera still opens only when asked to.
  const [scanning, setScanning] = useState(!ON_COMPUTER);
  const [payload, setPayload] = useState<PairingPayload | null>(null);
  const [error, setError] = useState('');
  // A link opened from outside the app arrives as the d parameter, also
  // while this screen is already open; read each new one once.
  const [linkSeen, setLinkSeen] = useState<string | undefined>(undefined);
  if (params.d && params.d !== linkSeen) {
    setLinkSeen(params.d);
    const result = readLink(`axiboard://pair?d=${params.d}`);
    setPayload(result.payload);
    setError(result.error);
  }
  const [pasted, setPasted] = useState('');
  const [name, setName] = useState(defaultName);
  const [pairing, setPairing] = useState(false);
  // The way to pair through: the local network unless the user picks one from the Internet.
  const [route, setRoute] = useState<RouteName>('lan');

  const read = (text: string) => {
    const result = readLink(text);
    setPayload(result.payload);
    setError(result.error);
  };

  const confirm = async () => {
    if (!payload) return;
    // The new computer takes the place of the one in use.
    if (!(await canLeaveComputer())) return;
    setPairing(true);
    setError('');
    try {
      await pair(payload, name.trim() || defaultName(), route);
      // Not only this screen: the ones under it show the computer used until now.
      leaveScreens();
      router.replace(homeHref);
    } catch (err: any) {
      setError(err.message);
      setPayload(null);
    } finally {
      setPairing(false);
    }
  };

  if (payload) {
    return (
      <View style={styles.screen}>
        <View style={styles.content}>
          <Text style={styles.heading}>Pair with {payload.desktopName}?</Text>
          <Text style={styles.text}>This {DEVICE} will be able to see and drive Axiboard on that computer while phone access is on there.</Text>
          <Text style={styles.label}>Name of this {DEVICE}</Text>
          <VoiceInput value={name} onChangeText={setName} style={styles.input} placeholderTextColor={colors.textFaint} />
          <RoutePicker internet={payload.routes} value={route} onChange={setRoute} label="Pair through" />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Pressable onPress={confirm} disabled={pairing} style={[styles.primary, pairing && { opacity: 0.6 }]} accessibilityRole="button">
            {pairing ? <ActivityIndicator color={chrome.button.text} /> : <Text style={styles.primaryText}>Pair</Text>}
          </Pressable>
          <Pressable onPress={() => setPayload(null)} style={styles.secondary} accessibilityRole="button">
            <Text style={styles.secondaryText}>{ON_COMPUTER ? 'Use another code' : 'Scan another code'}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const scan = () => {
    prepareQrReader();
    setScanning(true);
    if (!permission?.granted) requestPermission().catch(() => {});
  };

  const camera = (
    <>
      {permission?.granted && scanning ? (
        <View style={styles.cameraFrame}>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing={ON_COMPUTER ? 'front' : 'back'}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => {
              if (!payload) read(data);
            }}
          />
        </View>
      ) : (
        <Pressable onPress={scan} style={styles.primary} accessibilityRole="button">
          <Text style={styles.primaryText}>Scan the pairing code</Text>
        </Pressable>
      )}
    </>
  );
  const paste = (
    <>
      <Text style={styles.label}>{ON_COMPUTER ? 'Paste the pairing link' : 'Or paste the pairing link'}</Text>
      <TextInput value={pasted} onChangeText={setPasted} placeholder="axiboard://pair?d=…" placeholderTextColor={colors.textFaint} autoCapitalize="none" autoCorrect={false} autoFocus={ON_COMPUTER} style={styles.input} onSubmitEditing={() => read(pastedLink(pasted))} />
      <Pressable onPress={() => read(pastedLink(pasted))} disabled={!pasted.trim()} style={[styles.secondary, !pasted.trim() && { opacity: 0.4 }]} accessibilityRole="button">
        <Text style={styles.secondaryText}>Use this link</Text>
      </Pressable>
    </>
  );
  return (
    <ScrollView style={styles.screenScroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.text}>
        On the computer, turn on the Mobile app access switch in Axiboard&apos;s sidebar. Its pairing code appears on its own the first time; later, click the phone button next to the switch and choose Add a device. In Axiboard Server, open Phone access: t turns it on, and a shows the code.
        {ON_COMPUTER ? " There, choose Copy link (c in Axiboard Server) and bring the link here: paste it below, or just open it. This computer's camera can read the code too." : ''}
      </Text>
      {ON_COMPUTER ? null : <TryDemo />}
      {ON_COMPUTER ? paste : camera}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {ON_COMPUTER ? camera : paste}
      {shell && !shell.vault.secure ? <Text style={styles.error}>This computer has no keychain the app can use (GNOME Keyring or KWallet): the key of the computer you pair is kept in a file that other programs of yours could read.</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  screenScroll: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.xl, gap: spacing.md, width: '100%', maxWidth: 640, alignSelf: 'center' },
  heading: { color: colors.text, fontSize: 20, fontWeight: '600' },
  text: { color: colors.textDim, fontSize: 15, lineHeight: 20 },
  label: { color: colors.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.4, marginTop: spacing.sm },
  input: {
    color: colors.text,
    backgroundColor: colors.surface,
    borderRadius: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 15,
  },
  cameraFrame: { height: 300, borderRadius: 10, overflow: 'hidden', backgroundColor: '#000' },
  primary: { backgroundColor: chrome.button.background, borderRadius: 10, paddingVertical: 13, alignItems: 'center', ...chrome.button.frame },
  primaryText: { color: chrome.button.text, fontSize: 17, fontWeight: '600' },
  secondary: { paddingVertical: 11, alignItems: 'center' },
  secondaryText: { color: colors.accent, fontSize: 15 },
  error: { color: colors.danger, fontSize: 15 },
});
