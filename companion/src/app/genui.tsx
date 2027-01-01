// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useCallback, useRef, type ComponentType, type Ref } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Linking, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

import { useGenUi } from '@/genui/store';
import { act } from '@/projects/queries';
import { tellNotTyped } from '@/sessions/type-in';
import { request, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { terminalSend } from '@axiboard/shared/attachment-paste';

// react-native-webview types its class as WebView<P = undefined>, which makes
// every prop `never`; give it the shape it actually has.
type WebViewHandle = { injectJavaScript(script: string): void };
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

/** The page is a few megabytes: a slow link takes its time. */
const PAGE_TIMEOUT_MS = 90_000;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** What a button or a form of the interface sends: typed into the session, then Enter, as on the desktop. */
async function sendLine(sessionId: string, text: string): Promise<void> {
  const { writes, enterAfterMs } = terminalSend(text, []);
  for (const data of writes) await request('terminal-input', [sessionId, data]);
  await pause(enterAfterMs);
  await request('terminal-input', [sessionId, '\r']);
}

/**
 * An interface an agent showed (show_ui), drawn by the computer's own renderer
 * in a page with no network. What it can do is what it can on the computer:
 * send a message to its session, or open a web link (asked about first).
 */
export default function GenUiScreen() {
  const shown = useGenUi((s) => s.shown);
  const insets = useSafeAreaInsets();
  const web = useRef<WebViewHandle>(null);
  const online = useConnection((s) => s.status.state === 'online');
  const running = useConnection((s) => !!shown?.sessionId && s.live[shown.sessionId]?.exited === false);
  const page = useQuery({
    queryKey: ['gen-ui-page'],
    queryFn: async () => (await act<{ html: string }>('get-gen-ui-page', [], { timeoutMs: PAGE_TIMEOUT_MS })).html,
    enabled: online,
    staleTime: Infinity,
  });

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let message: any;
      try {
        message = JSON.parse(event.nativeEvent.data);
      } catch {
        return;
      }
      if (message.type === 'ready' && shown) {
        web.current?.injectJavaScript(`window.dispatchEvent(new CustomEvent('genui-show', { detail: ${JSON.stringify(shown.source)} }));true;`);
      } else if (message.type === 'send' && typeof message.text === 'string') {
        if (!shown?.sessionId || !running) {
          Alert.alert('Not sent', 'The session is not running.');
          return;
        }
        sendLine(shown.sessionId, message.text)
          .then(() => Alert.alert('Sent', 'The answer was sent to the session.'))
          .catch((err: unknown) => tellNotTyped('Could not send', err));
      } else if (message.type === 'open' && typeof message.url === 'string' && /^https?:\/\//i.test(message.url)) {
        Alert.alert('Open this link?', message.url, [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Open',
            onPress: () => {
              void Linking.openURL(message.url);
            },
          },
        ]);
      }
    },
    [shown, running],
  );

  return (
    <KeyboardAvoidingView style={[styles.screen, { paddingBottom: insets.bottom }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}>
      <Stack.Screen options={{ title: shown?.title || 'Interface' }} />
      {!shown ? (
        <Text style={styles.note}>This interface is no longer available.</Text>
      ) : page.data ? (
        <WebView
          ref={web}
          source={{ html: page.data }}
          originWhitelist={['*']}
          onMessage={onMessage}
          // Nothing it holds leads elsewhere: links come as messages.
          onShouldStartLoadWithRequest={(to) => to.url.startsWith('about:') || to.url.startsWith('data:')}
          setSupportMultipleWindows={false}
          style={styles.web}
          containerStyle={styles.web}
          accessibilityLabel={shown.title}
        />
      ) : (
        <View style={styles.center}>{page.error ? <Text style={styles.note}>{page.error.message}</Text> : <ActivityIndicator color={colors.accent} />}</View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  web: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  note: { color: colors.textDim, textAlign: 'center', padding: spacing.lg },
});
