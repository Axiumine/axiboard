// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useEffect, useRef, useState, type ComponentType, type Ref } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

import { terminalLook } from '@/app-theme/active';
import { useWindowInsets } from '@/layout/bottomInset';
import { useModalKeyboard } from '@/layout/useModalKeyboard';
import { onDesktopEvent, request, useConnection } from '@/store/connection';
import { TERMINAL_HTML } from '@/terminal/terminal-html.generated';
import { chrome, colorScheme, colors, fixed, spacing } from '@/theme';

// react-native-webview types its class as WebView<P = undefined>, which makes
// every prop `never`; give it the shape it actually has.
type WebViewHandle = { injectJavaScript(script: string): void };
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

const CLOSED = 'The dashboard closed.';
/** The keys the dashboard moves with, for a device with no keyboard of its own. */
const KEYS: readonly [label: string, data: string][] = [
  ['↑', '\x1b[A'],
  ['↓', '\x1b[B'],
  ['←', '\x1b[D'],
  ['→', '\x1b[C'],
  ['Tab', '\t'],
  ['Enter', '\r'],
  ['Esc', '\x1b'],
  ['q', 'q'],
];

/**
 * The computer's own dashboard of the queue, read only, in a terminal of this
 * device's size: its output comes as it is drawn, and what is typed goes to it.
 */
function DashboardTerminal({ projectId, onOver }: { projectId: string; onOver: (why: string) => void }) {
  const webRef = useRef<WebViewHandle>(null);
  const id = useRef<string | null>(null);
  const opening = useRef(false);
  const gone = useRef(false);
  /** What came before the computer said which dashboard is this one. */
  const early = useRef<[event: string, args: unknown[]][]>([]);

  const run = useCallback((js: string) => webRef.current?.injectJavaScript(`${js};true;`), []);
  const send = useCallback((data: string) => {
    if (id.current) request('merge-queue-dashboard-input', [id.current, data]).catch(() => {});
  }, []);

  const hear = useCallback(
    (event: string, args: unknown[]) => {
      if (args[0] !== id.current) return;
      if (event === 'merge-queue-dashboard-data') run(`ax.write(${JSON.stringify(args[1])})`);
      else if (event === 'merge-queue-dashboard-exit') onOver(CLOSED);
    },
    [run, onOver],
  );

  useEffect(
    () =>
      onDesktopEvent((event, args) => {
        if (!event.startsWith('merge-queue-dashboard-')) return;
        if (id.current) hear(event, args);
        else early.current.push([event, args]);
      }),
    [hear],
  );

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      if (id.current) request('close-merge-queue-dashboard', [id.current]).catch(() => {});
    };
  }, []);

  const start = useCallback(
    async (size: { cols: number; rows: number }) => {
      if (opening.current) return;
      opening.current = true;
      try {
        const answer = await request('open-merge-queue-dashboard', [projectId, size]);
        if (!answer.id) {
          onOver(answer.error ?? CLOSED);
          return;
        }
        if (gone.current) {
          request('close-merge-queue-dashboard', [answer.id]).catch(() => {});
          return;
        }
        id.current = answer.id;
        run(`ax.reset('', ${size.cols}, ${size.rows})`);
        for (const [event, args] of early.current.splice(0)) hear(event, args);
      } catch (err: any) {
        onOver(err.message);
      }
    },
    [projectId, run, hear, onOver],
  );

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let message: any;
      try {
        message = JSON.parse(event.nativeEvent.data);
      } catch {
        return;
      }
      if (message.type === 'ready') {
        if (terminalLook) run(`ax.theme(${JSON.stringify(terminalLook)}, ${colorScheme === 'light' || chrome.highContrast ? 4.5 : 1})`);
        run('ax.measure()');
      } else if (message.type === 'measure' && message.cols && message.rows) {
        const size = { cols: message.cols, rows: message.rows };
        if (!id.current) {
          void start(size);
          return;
        }
        run(`ax.resize(${size.cols}, ${size.rows})`);
        request('resize-merge-queue-dashboard', [id.current, size]).catch(() => {});
      } else if (message.type === 'input') {
        send(message.data);
      }
    },
    [run, send, start],
  );

  const background = { backgroundColor: terminalLook?.background ?? fixed.terminal };
  return (
    <>
      <View style={[styles.web, background]}>
        <WebView ref={webRef} source={{ html: TERMINAL_HTML }} originWhitelist={['*']} onMessage={onMessage} style={[styles.web, background]} containerStyle={[styles.web, background]} bounces={false} scrollEnabled={false} keyboardDisplayRequiresUserAction={false} accessibilityLabel="Live dashboard" />
      </View>
      <View style={styles.keys}>
        {KEYS.map(([label, data]) => (
          <Pressable key={label} onPress={() => send(data)} style={styles.key} accessibilityRole="button" accessibilityLabel={label}>
            <Text style={styles.keyText}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </>
  );
}

/** The live dashboard over the screen. It ends when it is closed, and with the connection. */
export function LiveDashboard({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const insets = useWindowInsets();
  const keyboard = useModalKeyboard();
  const online = useConnection((s) => s.status.state === 'online');
  const [over, setOver] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  // A connection that drops takes the computer's program with it.
  if (!online && !over) setOver(CLOSED);
  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: keyboard || insets.bottom }]}>
        <View style={styles.bar}>
          <Text style={styles.note}>The queue&apos;s own dashboard, read only. Arrows and Tab move in it, q quits it.</Text>
          <Pressable onPress={onClose} style={styles.key} accessibilityRole="button">
            <Text style={styles.keyText}>Close</Text>
          </Pressable>
        </View>
        {over ? (
          <View style={styles.bar}>
            <Text style={styles.note} accessibilityRole="alert">
              {over}
            </Text>
            <Pressable
              onPress={() => {
                setOver(null);
                setRound((n) => n + 1);
              }}
              disabled={!online}
              style={styles.key}
              accessibilityRole="button"
            >
              <Text style={styles.keyText}>Open again</Text>
            </Pressable>
          </View>
        ) : (
          <DashboardTerminal key={round} projectId={projectId} onOver={setOver} />
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  web: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md },
  note: { flex: 1, color: colors.textDim, fontSize: 13, lineHeight: 18 },
  keys: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, padding: spacing.sm },
  key: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: 8, borderWidth: 1, borderColor: colors.border },
  keyText: { color: colors.text, fontSize: 14 },
});
