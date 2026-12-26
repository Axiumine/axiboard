// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the two ends of the IDE bridge's socket read from each other, checked
// before it is used (ide-bridge-protocol.ts). A message that does not have what
// its kind says is one of a kind nobody knows: it is not acted on.

import { fieldsOf, isList } from '../common/unknown-values';
import type { AppMessage, BridgeMessage, BridgeServerInfo } from './ide-bridge-protocol';

/** A message of Axiboard after its hello, as it arrives: the bridge looks at `folders`, `basePort`, `error` and `handover` itself. */
export type FromApp =
  | { t: 'open'; rid: number; key: string; folders?: unknown; basePort?: unknown }
  | Extract<AppMessage, { t: 'close' }>
  | { t: 'reply'; key: string; callId: number; result?: unknown; error?: unknown }
  | { t: 'shutdown'; handover?: unknown };

/** A message of the bridge as it arrives: Axiboard looks at the arguments of a call itself. */
export type FromBridge =
  | Exclude<BridgeMessage, { t: 'call' }>
  | { t: 'call'; key: string; callId: number; name: string; args?: unknown };

const isText = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number => typeof value === 'number';
const isFlag = (value: unknown): value is boolean => typeof value === 'boolean';

function isServerInfo(value: unknown): value is BridgeServerInfo {
  const server = fieldsOf(value);
  return isText(server.key) && isNumber(server.port) && isList(server.folders) && server.folders.every(isText) && isFlag(server.connected);
}

type Check = (message: Record<string, unknown>) => boolean;
type Checks = Map<unknown, Check>;

const FROM_APP = new Map<unknown, Check>([
  ['open', m => isNumber(m.rid) && isText(m.key)],
  ['close', m => isText(m.key)],
  ['reply', m => isText(m.key) && isNumber(m.callId)],
  ['shutdown', () => true],
]);

const FROM_BRIDGE = new Map<unknown, Check>([
  ['welcome', m => isNumber(m.protocol) && isText(m.version) && isNumber(m.pid) && isList(m.servers) && m.servers.every(isServerInfo)],
  ['opened', m => isNumber(m.rid) && isText(m.key) && isNumber(m.port)],
  ['failed', m => isNumber(m.rid) && isText(m.error)],
  ['call', m => isText(m.key) && isNumber(m.callId) && isText(m.name)],
  ['cli', m => isText(m.key) && isFlag(m.connected)],
]);

const passes = (checks: Checks, value: unknown): boolean => checks.get(fieldsOf(value).t)?.(fieldsOf(value)) === true;

export function isFromApp(value: unknown): value is FromApp {
  return passes(FROM_APP, value);
}

export function isFromBridge(value: unknown): value is FromBridge {
  return passes(FROM_BRIDGE, value);
}
