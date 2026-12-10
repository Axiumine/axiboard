// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the desktop says to a phone once the handshake is done, and why it may
// refuse one (remote-server.js).
//
// The protocol version stays 1: the handshake refuses a phone of another
// version, so a new version would lock out every installed phone. The API
// grows by adding methods, which the hello's `methods` lists (capabilities);
// a method whose parameters must change in a way an older phone cannot send
// gets a new name instead.

import { PROTOCOL_VERSION } from '../remote-protocol';

/** The computer's Internet ways in, as wss:// addresses. */
type InternetRoutes = Partial<Record<'cloudflare' | 'ngrok', string>>;

/** The encrypted `remote-access-hello` event, the first the desktop sends. */
type Hello = {
  v: number;
  appVersion: string;
  desktop: string;
  device: { id: string; name: string };
  methods: string[];
  /** A computer that has them sends its access key and Internet ways in, so a phone paired before learns them. */
  accessKey?: string;
  routes?: InternetRoutes;
};

type RejectReason = 'unknown-device' | 'revoked' | 'pairing-failed' | 'protocol';

/** The WebSocket close codes of a refused phone. */
const REJECTIONS: Readonly<Record<number, RejectReason>> = { 4002: 'protocol', 4003: 'unknown-device', 4004: 'revoked', 4005: 'pairing-failed' };

export { PROTOCOL_VERSION, REJECTIONS };
export type { Hello, InternetRoutes, RejectReason };
