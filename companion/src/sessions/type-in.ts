// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert } from 'react-native';

import { ConnectionError } from '@/remote/client';
import { request } from '@/store/connection';

// What is typed key by key in a session's terminal. The computer may refuse it,
// as for a session that uses its screen (remote-api.ts): the user is told once,
// and again only after something was typed. A lost connection shows by itself.

const refused = new Set<string>();

export async function typeIn(sessionId: string, data: string): Promise<void> {
  try {
    await request('terminal-input', [sessionId, data]);
    refused.delete(sessionId);
  } catch (err) {
    if (err instanceof ConnectionError || refused.has(sessionId)) return;
    refused.add(sessionId);
    Alert.alert('Not typed', err instanceof Error ? err.message : String(err));
  }
}
