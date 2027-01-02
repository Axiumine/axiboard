// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { createElement, useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { needShell } from '../shell';

// react-native-webview on a computer, as much of it as the app uses: one of the
// app's own pages (`source.html`: the terminal, the editor) in a frame, at an
// origin of its own that can only talk to the app; a page of GitHub
// (`source.uri`) in an Electron <webview>.

type Handle = { injectJavaScript(script: string): void; goBack(): void; goForward(): void; reload(): void; stopLoading(): void };
type NavState = { url: string; canGoBack: boolean; canGoForward: boolean; loading: boolean };
type Props = {
  source: { html: string } | { uri: string };
  /** The page runs the scripts it makes itself, as blobs: the Lens does. */
  makesParts?: boolean;
  /** The page shows an HTML file of a project: a page of the web (desktop/src/addresses.ts, FILE_POLICY). */
  isFile?: boolean;
  ref?: Ref<Handle>;
  style?: StyleProp<ViewStyle>;
  onMessage?: (event: { nativeEvent: { data: string } }) => void;
  /** Of a page that shows a file: where it goes by itself. It stays where it is, whatever this answers. */
  onShouldStartLoadWithRequest?: (request: { url: string }) => boolean;
  onNavigationStateChange?: (state: NavState) => void;
  onLoadProgress?: (event: { nativeEvent: { progress: number } }) => void;
  renderError?: (domain: string | undefined, code: number, description: string) => ReactNode;
  accessibilityLabel?: string;
};

// The addresses of the app's pages, asked for once each.
const served = new Map<string, Promise<string>>();
function addressOf(html: string, makesParts: boolean, isFile: boolean): Promise<string> {
  let address = served.get(html);
  if (!address) served.set(html, (address = needShell().servePage(html, makesParts, isFile)));
  return address;
}

// A frame is 300 by 150 when nothing says otherwise, and would not get lower than that.
const FILL: CSSProperties = { border: 0, width: '100%', height: '100%', minWidth: 0, minHeight: 0, flex: 1, display: 'flex' };

export function WebView(props: Props) {
  return 'html' in props.source ? <OwnPage {...props} html={props.source.html} /> : <WebPage {...props} uri={props.source.uri} />;
}

function OwnPage({ html, makesParts = false, isFile = false, ref, style, onMessage, onShouldStartLoadWithRequest, accessibilityLabel }: Props & { html: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [address, setAddress] = useState<string | null>(null);
  const heard = useRef(onMessage);
  useEffect(() => {
    heard.current = onMessage;
  }, [onMessage]);
  useEffect(() => {
    let current = true;
    addressOf(html, makesParts, isFile).then(
      (url) => {
        if (current) setAddress(url);
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [html, makesParts, isFile]);
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const data = (event.data as { axiboardPage?: unknown } | null)?.axiboardPage;
      if (typeof data === 'string') heard.current?.({ nativeEvent: { data } });
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);
  const goes = useRef(onShouldStartLoadWithRequest);
  useEffect(() => {
    goes.current = onShouldStartLoadWithRequest;
  }, [onShouldStartLoadWithRequest]);
  useEffect(() => (isFile ? needShell().onPageGoes((url) => void goes.current?.({ url })) : undefined), [isFile]);
  useImperativeHandle(
    ref,
    () => ({
      // The page's origin is its own and unknown ("null"): the frame is the address.
      injectJavaScript: (script) => frame.current?.contentWindow?.postMessage({ axiboardRun: script }, '*'),
      goBack() {},
      goForward() {},
      reload() {},
      stopLoading() {},
    }),
    [],
  );
  return <View style={[styles.fill, style]}>{address ? <iframe ref={frame} src={address} sandbox={isFile ? 'allow-scripts allow-forms' : 'allow-scripts'} title={accessibilityLabel || 'Page'} style={FILL} /> : null}</View>;
}

/** What is used of Electron's <webview> element. */
type WebviewElement = HTMLElement & {
  getURL(): string;
  canGoBack(): boolean;
  canGoForward(): boolean;
  isLoading(): boolean;
  goBack(): void;
  goForward(): void;
  reload(): void;
  stop(): void;
};

function WebPage({ uri, ref, style, onNavigationStateChange, onLoadProgress, renderError }: Props & { uri: string }) {
  const [page, setPage] = useState<WebviewElement | null>(null);
  const [failure, setFailure] = useState<{ code: number; description: string } | null>(null);
  const navigated = useRef(onNavigationStateChange);
  const progressed = useRef(onLoadProgress);
  useEffect(() => {
    navigated.current = onNavigationStateChange;
    progressed.current = onLoadProgress;
  }, [onNavigationStateChange, onLoadProgress]);
  useEffect(() => {
    if (!page) return;
    // The element answers nothing about its page before the first one is there.
    let ready = false;
    const tell = () => navigated.current?.(ready ? { url: page.getURL(), canGoBack: page.canGoBack(), canGoForward: page.canGoForward(), loading: page.isLoading() } : { url: uri, canGoBack: false, canGoForward: false, loading: true });
    const progress = (value: number) => progressed.current?.({ nativeEvent: { progress: value } });
    const failed = (event: Event) => {
      const { errorCode, errorDescription, isMainFrame } = event as Event & { errorCode: number; errorDescription: string; isMainFrame: boolean };
      // -3: stopped, or left for another page.
      if (isMainFrame && errorCode !== -3) setFailure({ code: errorCode, description: errorDescription });
    };
    const events: [string, (event: Event) => void][] = [
      [
        'did-start-loading',
        () => {
          setFailure(null);
          progress(0.1);
          tell();
        },
      ],
      [
        'dom-ready',
        () => {
          ready = true;
          progress(0.8);
        },
      ],
      [
        'did-stop-loading',
        () => {
          progress(1);
          tell();
        },
      ],
      ['did-navigate', tell],
      ['did-navigate-in-page', tell],
      ['did-fail-load', failed],
    ];
    for (const [name, listener] of events) page.addEventListener(name, listener);
    return () => {
      for (const [name, listener] of events) page.removeEventListener(name, listener);
    };
  }, [page, uri]);
  useImperativeHandle(
    ref,
    () => ({
      injectJavaScript() {},
      goBack: () => page?.goBack(),
      goForward: () => page?.goForward(),
      reload: () => page?.reload(),
      stopLoading: () => page?.stop(),
    }),
    [page],
  );
  return (
    <View style={[styles.fill, style]}>
      {/* The main process checks the address and the session, whatever is written here (desktop/src/web-pages.ts). */}
      {createElement('webview', { ref: setPage, src: uri, partition: 'persist:github-web', allowpopups: 'true', style: FILL })}
      {failure ? renderError?.(undefined, failure.code, failure.description) : null}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });

export default WebView;
