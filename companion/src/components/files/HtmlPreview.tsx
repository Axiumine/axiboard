// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useMemo, type ComponentType } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView as RNWebView, type WebViewProps } from 'react-native-webview';

import { isolatedPage } from '@/files/html-preview';
import { fixed } from '@/theme';

// As in CodeEditor: react-native-webview types its class so that every prop is `never`.
const WebView = RNWebView as unknown as ComponentType<WebViewProps>;

/** The page of a file is the first thing it loads; anything else would leave it. */
const isOwn = (url: string): boolean => url === 'about:blank' || url.startsWith('data:') || url.startsWith('about:srcdoc');

/** An HTML file drawn as a page that reaches nothing (html-preview.ts). It hears nothing of the app, and tells it nothing. */
export function HtmlPreview({ content, name }: { content: string; name: string }) {
  const html = useMemo(() => isolatedPage(content), [content]);
  return (
    <View style={styles.fill}>
      <WebView
        source={{ html }}
        originWhitelist={['about:*', 'data:*']}
        onShouldStartLoadWithRequest={({ url }) => isOwn(url)}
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
        style={styles.page}
        containerStyle={styles.fill}
        accessibilityLabel={`The page ${name}`}
      />
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 }, page: { flex: 1, backgroundColor: fixed.page } });
