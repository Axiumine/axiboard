// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { randomUUID } from 'expo-crypto';
import { router, useRootNavigationState } from 'expo-router';
import { useEffect } from 'react';
import { Alert, AppState } from 'react-native';

import { useConnection } from '@/store/connection';
import { sharingAvailable, takeShare, watchShares } from '../../modules/axiboard-share';
import { MAX_SHARED_BYTES, MAX_SHARED_CHARS, useSharedContent } from './content';

async function receive(): Promise<void> {
  try {
    const share = await takeShare(MAX_SHARED_BYTES, MAX_SHARED_CHARS);
    if (!share) return;
    if (!useConnection.getState().desktop) {
      Alert.alert('No computer yet', 'Pair Axiboard with a computer, then share again.');
      return;
    }
    const id = randomUUID();
    useSharedContent.getState().put({ ...share, id });
    router.push({ pathname: '/new', params: { shared: id } });
  } catch (err) {
    Alert.alert('Could not take what was shared', err instanceof Error ? err.message : String(err));
  }
}

/** Opens New session with what another app shared, at the start and while the app runs. */
export function ShareReceiver() {
  const loaded = useConnection((s) => s.loaded);
  // The screens must be there before one is pushed.
  const ready = !!useRootNavigationState()?.key && loaded;
  useEffect(() => {
    if (!ready || !sharingAvailable) return;
    void receive();
    const stop = watchShares(() => void receive());
    // An activity Android made again does not say it: looked for when the app is back.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void receive();
    });
    return () => {
      stop();
      subscription.remove();
    };
  }, [ready]);
  return null;
}
