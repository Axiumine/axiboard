// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useRef, useState, type ComponentType, type Ref } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, View } from 'react-native';
import { WebView as RNWebView, type WebViewProps } from 'react-native-webview';

import { HeaderButton } from '@/components/HeaderButton';
import { readAsset } from '@/files/page/assets';
import { FILE_PAGE_HTML } from '@/files/page/file-page.generated';
import { useTrail, type Stores } from '@/files/page/trail';
import { colors, fixed, spacing } from '@/theme';

type Handle = { injectJavaScript(script: string): void };
// As in CodeEditor: react-native-webview types its class so that every prop is `never`. `isFile`: what the computer's stand-in reads (shell/shims/webview.tsx).
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<Handle>; isFile?: boolean }>;

/** The host the page believes it is on (scripts/file-page/files.ts): it does not exist. */
const ORIGIN = 'https://page.axiboard.invalid/';

type Message = { op: 'ready' } | { op: 'shown' } | { op: 'file'; id: number; path: string } | { op: 'go'; path: string; hash: string; stores?: Stores } | { op: 'open'; url: string };

/** The path of an address of the page's own host. */
const pathOf = (url: string): string => decodeURIComponent(url.slice(ORIGIN.length).split(/[?#]/)[0] ?? '');

/**
 * An HTML file as the page it is: with the styles, the pictures, the scripts and the data beside it, and its links, to the other
 * pages of the project here and to a site in the browser. It is a stranger's page: it has nothing of the app, no address and no
 * storage of its own, and only the files that the computer's own preview gives it (files/page/assets.ts). `root`: the folder of
 * the project it is in; null for a file of none, which shows alone.
 */
export function HtmlPreview({ content, name, root, path }: { content: string; name: string; root: string | null; path: string }) {
  const trail = useTrail({ root, path, html: content });
  const { stop, at, stores } = trail;
  const isInside = at > 0 || !!trail.forward;
  return (
    <View style={styles.fill}>
      {isInside ? (
        <View style={styles.bar}>
          <HeaderButton icon="chevron-back" accessibilityLabel="Back" disabled={!trail.back} onPress={() => trail.back?.()} />
          <HeaderButton icon="chevron-forward" accessibilityLabel="Forward" disabled={!trail.forward} onPress={() => trail.forward?.()} />
          <Text style={styles.path} numberOfLines={1}>
            {stop.path}
          </Text>
          {trail.home ? <HeaderButton icon="home-outline" accessibilityLabel={`Back to ${name}`} onPress={trail.home} /> : null}
        </View>
      ) : null}
      {/* Each page starts from nothing, as in a browser. */}
      <Page key={`${at}:${stop.path}:${stop.html.length}:${stop.html.slice(0, 200)}`} html={stop.html} path={stop.path} hash={stop.hash} stores={stores} root={root} name={name} onGo={trail.go} />
    </View>
  );
}

type PageProps = { html: string; path: string; hash: string; stores: Stores; root: string | null; name: string; onGo: (path: string, hash: string, stores?: Stores) => Promise<void> };

function Page({ html, path, hash, stores, root, name, onGo }: PageProps) {
  const page = useRef<Handle>(null);
  const [isShown, setShown] = useState(false);
  const call = (what: string, ...values: unknown[]) => page.current?.injectJavaScript(`axiboardFile.${what}(${values.map((value) => JSON.stringify(value)).join(',')}); true;`);
  const give = async (id: number, wanted: string) => call('file', id, root ? await readAsset(root, wanted) : null);
  const open = (url: string) => void Linking.openURL(url).catch(() => {});
  const onMessage = ({ nativeEvent: { data } }: { nativeEvent: { data: string } }) => {
    const message = JSON.parse(data) as Message;
    if (message.op === 'ready') call('show', { html, path, hash, stores });
    else if (message.op === 'shown') setShown(true);
    else if (message.op === 'file') void give(message.id, message.path);
    else if (message.op === 'go') void onGo(message.path, message.hash, message.stores);
    else if (message.op === 'open' && /^(https?|mailto):/.test(message.url)) open(message.url);
  };
  return (
    <View style={styles.fill}>
      <WebView
        ref={page}
        isFile
        source={{ html: FILE_PAGE_HTML, baseUrl: ORIGIN }}
        originWhitelist={['*']}
        onMessage={onMessage}
        // The page is where it was put: a place it goes to by itself is told here, and it stays.
        onShouldStartLoadWithRequest={({ url }) => {
          if (url === ORIGIN || url.startsWith('about:') || url.startsWith('data:')) return true;
          if (url.startsWith(ORIGIN)) void onGo(pathOf(url), '');
          return false;
        }}
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        domStorageEnabled={false}
        thirdPartyCookiesEnabled={false}
        sharedCookiesEnabled={false}
        incognito
        javaScriptCanOpenWindowsAutomatically={false}
        setSupportMultipleWindows={false}
        allowsLinkPreview={false}
        geolocationEnabled={false}
        mediaPlaybackRequiresUserAction
        allowsInlineMediaPlayback
        style={styles.page}
        containerStyle={styles.fill}
        accessibilityLabel={`The page ${name}`}
      />
      {isShown ? null : <ActivityIndicator color={colors.accent} style={styles.wait} accessibilityLabel="Loading the page" />}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { flex: 1, backgroundColor: fixed.page },
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  path: { flex: 1, color: colors.textDim, fontSize: 13 },
  wait: { position: 'absolute', top: spacing.xl, alignSelf: 'center' },
});
