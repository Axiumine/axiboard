// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ConnectionStatus } from '@/remote/client';
import type { SavedDesktop } from '@/store/desktops';

/** An address of a tailnet: a name of Tailscale's, or an address of its 100.64.0.0/10. */
function onTailnet(address: string): boolean {
  if (/\.ts\.net(?=$|[:/])/.test(address)) return true;
  const match = /^(?:wss?:\/\/)?100\.(\d+)\./.exec(address);
  return !!match && Number(match[1]) >= 64 && Number(match[1]) <= 127;
}

/** By which network the computer is reached. */
function networkOf(route: SavedDesktop['route'], address: string): string {
  if (route === 'cloudflare') return 'through Cloudflare';
  if (route === 'ngrok') return 'through ngrok';
  return onTailnet(address) ? 'on your tailnet' : 'on your network';
}

/** "09:12", as the computer's screen was when it last answered. */
export function clock(time: number): string {
  const at = new Date(time);
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
}

/** What the connection to `desktop` is, in a few words. `since` is when it stopped answering, when it had answered. */
export function connectionWords(status: ConnectionStatus, desktop: Pick<SavedDesktop, 'route'>, since: number | null): string {
  if (status.state === 'online') return `Connected ${networkOf(desktop.route, status.address)}`;
  if (since !== null) return `Not connected since ${clock(since)}`;
  return status.state === 'connecting' ? 'Connecting…' : 'Not connected';
}
