// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What one tunnel of the access from the phone is doing, in the words of the desktop's dialog and of the terminal.

/** What is read of the access to tell it. */
interface AccessTunnels {
  readonly enabled: boolean;
  readonly tunnels?: Readonly<Record<string, { readonly configured?: boolean; readonly running?: boolean; readonly error?: string; readonly url?: string } | undefined>> | undefined;
}

interface TunnelState {
  readonly text: string;
  readonly tone: 'muted' | 'danger' | 'ok';
}

function tunnelState(status: AccessTunnels, provider: string): TunnelState {
  const tunnel = status.tunnels?.[provider];
  if (!tunnel?.configured) return { text: 'Not set up', tone: 'muted' };
  if (tunnel.error) return { text: tunnel.error, tone: 'danger' };
  if (tunnel.url) return { text: tunnel.url.replace(/^wss:\/\//, ''), tone: 'ok' };
  if (tunnel.running) return { text: 'Connecting…', tone: 'muted' };
  return { text: status.enabled ? 'Not running' : 'Runs while access is on', tone: 'muted' };
}

export { tunnelState };
