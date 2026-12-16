// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { WebSocketFactory } from './client';

// React Native's WebSocket takes headers for the opening request as a third argument.
// On a computer the shell opens it instead: socket.web.ts.
export const openSocket: WebSocketFactory = (url, headers) =>
  new (WebSocket as any)(url, undefined, headers ? { headers } : undefined) as ReturnType<WebSocketFactory>;
