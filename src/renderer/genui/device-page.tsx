// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An interface of show_ui on a paired device: the desktop's own renderer, built into a page of its own
// (scripts/build-renderer.mjs, buildDeviceGenUi) that the device's app shows in a frame. The app hands it the source
// with a `genui-show` event; the page answers with what a button or form sends, or the link it opens.
import { createRoot } from 'react-dom/client';
import { fieldOf } from '../../common/unknown-values';
import GenUiRenderer from './GenUiRenderer';

/** The way back to the app: react-native-webview's, which Axiboard Remote's frame has too. */
interface AppBridge {
  postMessage(message: string): void;
}

const tell = (message: { type: 'ready' } | { type: 'send'; text: string } | { type: 'open'; url: string }): void => {
  (Reflect.get(globalThis, 'ReactNativeWebView') as AppBridge | undefined)?.postMessage(JSON.stringify(message));
};

const host = document.getElementById('root');
if (host) {
  const root = createRoot(host);
  globalThis.addEventListener('genui-show', (event) => {
    const source = String(fieldOf(event, 'detail'));
    root.render(
      <GenUiRenderer
        source={source}
        onSend={(text) => {
          tell({ type: 'send', text });
        }}
        onOpenUrl={(url) => {
          tell({ type: 'open', url });
        }}
      />,
    );
  });
  tell({ type: 'ready' });
}
