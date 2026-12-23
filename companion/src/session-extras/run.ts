// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert } from 'react-native';

import { refreshSessionLists } from '@/sessions/refresh';

/** An action of a session's menu: what the computer refused is said, and the lists are read again. */
export async function runAction(action: Promise<unknown>): Promise<boolean> {
  try {
    const result: any = await action;
    if (result && typeof result === 'object' && result.error) throw new Error(result.error);
    return true;
  } catch (err: any) {
    Alert.alert('That did not work', err?.message || String(err));
    return false;
  } finally {
    refreshSessionLists();
  }
}
