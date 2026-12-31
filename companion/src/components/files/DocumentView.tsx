// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useRef, useState, type ComponentType, type Ref } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

import { PDF_HTML } from '@/documents/pdf-html.generated';
import { documentMessage, fileScripts } from '@/documents/page';
import { PPTX_HTML } from '@/documents/pptx-html.generated';
import { colors, spacing } from '@/theme';

// react-native-webview types its class as WebView<P = undefined>: the shape it actually has.
type WebViewHandle = { injectJavaScript(script: string): void };
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

/** The page is given as a string and goes nowhere else, whatever the document holds. */
const stays = ({ url }: { url: string }) => url === 'about:blank' || url.startsWith('data:');

/**
 * A PDF or a PowerPoint presentation of the computer, drawn in a page of the app (scripts/document-page): the
 * page has no network, runs no script of the document and follows no link. `base64` is the file's bytes.
 */
export function DocumentView({ kind, base64, name }: { kind: 'pdf' | 'pptx'; base64: string; name: string }) {
  const web = useRef<WebViewHandle>(null);
  const [pages, setPages] = useState<number | null>(null);
  const onMessage = (event: WebViewMessageEvent) => {
    const message = documentMessage(event.nativeEvent.data);
    if (message?.type === 'ready') for (const script of fileScripts(base64)) web.current?.injectJavaScript(script);
    else if (message?.type === 'shown') setPages(message.pages);
  };
  const unit = kind === 'pdf' ? 'page' : 'slide';
  return (
    <View style={styles.fill}>
      <WebView
        ref={web}
        source={{ html: kind === 'pdf' ? PDF_HTML : PPTX_HTML }}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={stays}
        onMessage={onMessage}
        style={styles.web}
        containerStyle={styles.web}
        nestedScrollEnabled
        setSupportMultipleWindows={false}
        allowsLinkPreview={false}
        allowFileAccess={false}
        accessibilityLabel={name}
      />
      {pages === null ? null : (
        <Text style={styles.count} accessibilityRole="text">
          {pages} {pages === 1 ? unit : `${unit}s`}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  web: { flex: 1, backgroundColor: colors.background },
  count: { color: colors.textDim, fontSize: 12, textAlign: 'center', paddingVertical: spacing.xs },
});
