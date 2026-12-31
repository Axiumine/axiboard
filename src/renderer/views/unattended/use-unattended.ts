// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The waits of sessions and the queue of the night, read now and at every change.
import { useCallback, useEffect, useState } from 'react';
import type { UnattendedState } from '../../../common/ipc/agents-unattended-api';
import { useIpcEvent } from '../../state/useIpcEvent';

const NOTHING: UnattendedState = { waits: [], night: [] };

const onChanged: typeof window.api.onUnattendedChanged = (callback) => window.api.onUnattendedChanged(callback);

export function useUnattended(): UnattendedState {
  const [state, setState] = useState(NOTHING);
  const read = useCallback((): void => {
    window.api
      .getUnattendedState()
      .then(setState)
      .catch(() => {
        setState(NOTHING);
      });
  }, []);
  useEffect(read, [read]);
  useIpcEvent(onChanged, read);
  return state;
}
