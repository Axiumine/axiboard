// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ComponentType, type Ref } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

import { KButton, KError, kstyles } from '@/components/knowledge/parts';
import { bringAnswer, openLens, searchOf, type LensAsk } from '@/knowledge/lens';
import { LENS_HTML } from '@/knowledge/lens-html.generated';
import { act } from '@/projects/queries';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { LENS_WARNING, LENS_WORDS, lensSilent } from '@axiboard/shared/knowledge-lens';
import type { LensOpened } from '@axiboard/shared/remote/dto-lens';

type WebViewHandle = { injectJavaScript(script: string): void };
/** `makesParts`: on a computer, the frame lets the page run the scripts it makes itself (shell/shims/webview). */
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle>; makesParts?: boolean }>;

/** Nothing is there: the page has no network. It gives the page an origin, and with it a place for what the Lens remembers. */
const ADDRESS = 'https://lens.axiboard.invalid/';

type Said = LensAsk & { type: 'ready' | 'ask' | 'shown' | 'failed' | 'copy' | 'open'; message?: string; text?: string; url?: string };

function askToOpen(url: string): void {
  Alert.alert('Open this link?', url, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Open', onPress: () => void Linking.openURL(url).catch(() => {}) },
  ]);
}

interface PageProps {
  lens: LensOpened;
  /** Opens it again on the computer, after the connection was lost. */
  reopen: () => Promise<unknown>;
  onFailed: (message: string) => void;
}

/** The Lens itself. What it asks for goes through the app, and it reaches nothing else. */
function LensPage({ lens, reopen, onFailed }: PageProps) {
  const web = useRef<WebViewHandle>(null);
  const [isShown, setShown] = useState(false);
  const tell = (script: string) => web.current?.injectJavaScript(script);
  const hear = ({ nativeEvent }: WebViewMessageEvent) => {
    const said = JSON.parse(nativeEvent.data) as Said;
    if (said.type === 'ready') tell(`window.axLens.open(${JSON.stringify(searchOf(lens))});true;`);
    else if (said.type === 'ask') void bringAnswer(said, tell, reopen);
    else if (said.type === 'shown') setShown(true);
    else if (said.type === 'copy') void Clipboard.setStringAsync(said.text ?? '');
    else if (said.type === 'open' && /^https?:\/\//i.test(said.url ?? '')) askToOpen(said.url ?? '');
    else if (said.type === 'failed') onFailed(said.message ?? '');
  };
  return (
    <View style={styles.screen}>
      <WebView
        ref={web}
        source={{ html: LENS_HTML, baseUrl: ADDRESS }}
        makesParts
        onMessage={hear}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={({ url }) => url.startsWith(ADDRESS) || url.startsWith('about:')}
        setSupportMultipleWindows={false}
        style={styles.web}
        containerStyle={styles.web}
        accessibilityLabel="Lens"
      />
      {isShown ? null : <ActivityIndicator style={styles.wait} color={colors.accent} />}
    </View>
  );
}

/** What stands instead of the Lens: it is off, does not answer, or did not load. */
function LensMissing({ title, text, button, error, onPress }: { title: string; text: string; button: string; error?: Error | null; onPress: () => void }) {
  return (
    <ScrollView contentContainerStyle={styles.missing}>
      <Text style={styles.title}>{title}</Text>
      <Text style={kstyles.help}>{text}</Text>
      <KError error={error ?? null} />
      <KButton label={button} primary onPress={onPress} />
    </ScrollView>
  );
}

const one = (value: string | string[] | undefined): string => (Array.isArray(value) ? value[0] : value) ?? '';

/**
 * The Lens of a folder: codebase-memory-mcp's own web page, which listens on the computer alone. It is drawn here with what
 * the computer brings of it through the encrypted channel, and no port of the computer is opened for it.
 */
export default function KnowledgeLensScreen() {
  const params = useLocalSearchParams<{ projectId: string; folder: string; workspace?: string }>();
  const [projectId, folder, workspace] = [one(params.projectId), one(params.folder), one(params.workspace) || 'galaxy'];
  const online = useConnection((s) => s.status.state === 'online');
  const insets = useSafeAreaInsets();
  const open = () => openLens(projectId, folder, workspace);
  const { data, error, refetch } = useQuery({ queryKey: ['lens', projectId, folder, workspace], queryFn: open, enabled: online, staleTime: Infinity, gcTime: 0, retry: false });
  const [failed, setFailed] = useState<string | null>(null);
  const [refused, setRefused] = useState<Error | null>(null);
  const again = () => {
    setFailed(null);
    void refetch();
  };
  const turnOn = () => {
    setRefused(null);
    act('turn-on-lens', []).then(again, setRefused);
  };
  const body = () => {
    if (failed !== null) return <LensMissing title={LENS_WORDS.unreached} text={`${failed}. The Code map, in the Overview, does not need it.`} button="Try again" onPress={again} />;
    if (error) return <LensMissing title={LENS_WORDS.unreached} text={error.message} button="Try again" onPress={again} />;
    if (!data) return <View style={styles.missing}>{online ? <ActivityIndicator color={colors.accent} /> : <Text style={kstyles.help}>Not connected to the computer.</Text>}</View>;
    if (!data.enabled) return <LensMissing title={LENS_WORDS.off} text={`${LENS_WORDS.about} ${LENS_WARNING}`} button={LENS_WORDS.turnOn} error={refused} onPress={turnOn} />;
    if (!data.reachable) return <LensMissing title={lensSilent(data.port)} text={LENS_WORDS.silentWhy} button="Try again" onPress={again} />;
    return <LensPage lens={data} reopen={open} onFailed={setFailed} />;
  };
  return (
    <View style={[styles.screen, { paddingBottom: insets.bottom }]}>
      <Stack.Screen options={{ title: 'Lens' }} />
      {body()}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  web: { flex: 1, backgroundColor: colors.background },
  wait: { position: 'absolute', top: spacing.xl, alignSelf: 'center' },
  missing: { padding: spacing.lg, gap: spacing.md },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
});
