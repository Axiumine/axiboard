// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Read by parity.test.ts as a source: how a call of the engine looks.
export async function calls(link: { request: (name: string, id?: string) => Promise<void> }): Promise<void> {
  await link.request('get-projects');
  await link.request('stop-session', 'a session');
}
