// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Since when the computer is not reached: what is on screen is as it was then.
import { create } from 'zustand';

import { useConnection } from './connection';

export const useLastOnline = create<{ at: number | null }>(() => ({ at: null }));

useConnection.subscribe?.((state, before) => {
  if (state.desktop?.deviceId !== before.desktop?.deviceId) useLastOnline.setState({ at: null });
  else if (before.status.state === 'online' && state.status.state !== 'online') useLastOnline.setState({ at: Date.now() });
});

/** "09:12", of the moment the connection went; null while it is there or was never. */
export function useAsItWasAt(): string | null {
  const online = useConnection((s) => s.status.state === 'online');
  const at = useLastOnline((s) => s.at);
  if (online || at === null) return null;
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
