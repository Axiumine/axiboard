// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert, Linking } from 'react-native';

import { openGenUi } from '@/genui/store';
import { hasCapability, request, useConnection } from '@/store/connection';

function openWeb(url: string): void {
  Linking.openURL(url).catch((err: unknown) => Alert.alert('Could not open it', err instanceof Error ? err.message : String(err)));
}

/** The interface an agent showed (show_ui), by the id in its link; its answers go to `sessionId`. */
async function openInterface(id: string, sessionId: string): Promise<void> {
  if (!hasCapability(useConnection.getState().status, 'get-gen-ui')) {
    Alert.alert('Interactive UI', 'Update Axiboard on the computer to see it here.');
    return;
  }
  try {
    const saved = await request('get-gen-ui', [id]);
    if (saved) openGenUi({ title: saved.title, source: saved.source, sessionId });
    else Alert.alert('Interactive UI', 'This interface is no longer available.');
  } catch (err) {
    Alert.alert('Could not open it', err instanceof Error ? err.message : String(err));
  }
}

/**
 * Opens the link the terminal's page tells of (scripts/build-terminal-html.mjs): a web page in the browser, or an
 * interface on its screen. A web address whose text may say another one (`asks`) is shown first. True when it was one.
 */
export function openTerminalLink(message: { type: string; url?: unknown; asks?: unknown; id?: unknown }, sessionId: string): boolean {
  const { type, url, id } = message;
  if (type === 'ui' && typeof id === 'string') {
    void openInterface(id, sessionId);
    return true;
  }
  if (type !== 'web' || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false;
  if (message.asks === true)
    Alert.alert('Open this link?', url, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Open', onPress: () => openWeb(url) },
    ]);
  else openWeb(url);
  return true;
}
