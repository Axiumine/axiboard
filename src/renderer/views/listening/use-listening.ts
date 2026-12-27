// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone as the main process tells every page of it.
import * as React from 'react';
import type { ListeningNow } from '../../../common/ipc/listening-api';
import { sayByHand } from '../../../common/shortcuts/say-by-hand';
import { optionalApi } from '../../state/optional-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import { platformIsMac } from '../../terminal/platform';

/** Null until it is told, and on a page that may not know. */
export function useListening(): ListeningNow | null {
  const [now, setNow] = React.useState<ListeningNow | null>(null);
  useIpcEvent(optionalApi()?.onListeningChanged, setNow);
  React.useEffect(() => {
    let isShown = true;
    // What was told meanwhile is newer than the answer.
    void Promise.resolve(optionalApi()?.getListening?.()).then((asked) => {
      if (isShown && asked) setNow((told) => told ?? asked);
    });
    return () => {
      isShown = false;
    };
  }, []);
  return now;
}

/** How to say something that always listening may not decide, with the keys as they are now. */
export function useByHand(what: string): string {
  return sayByHand(what, useListening()?.shortcut, platformIsMac());
}
