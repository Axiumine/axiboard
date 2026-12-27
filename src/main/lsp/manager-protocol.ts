// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the manager (manager.ts) says to a language server, and answers it: no state, only the messages.

import path from 'path';
import type { ServerDef } from './servers';
import { isObject } from '../../common/unknown-values';

export interface RpcParams {
  textDocument?: { uri?: string };
  items?: Array<{ section?: string }>;
  token?: string | number;
  value?: { kind?: string; title?: string; message?: string };
  type?: number;
  message?: string;
  processId?: number;
  rootUri?: string;
  rootPath?: string;
  workspaceFolders?: Array<{ uri: string; name: string }>;
  clientInfo?: { name: string };
  capabilities?: {
    workspace?: Record<string, unknown>;
    window?: Record<string, unknown>;
    textDocument?: Record<string, unknown>;
    [key: string]: unknown;
  };
  initializationOptions?: unknown;
  [key: string]: unknown;
}

export interface RpcMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: RpcParams | null;
  result?: unknown;
  error?: { message?: string };
}

/** The value of a dotted `section` ('python.analysis') in a settings object, or the whole object; null when absent. */
export function settingsSection(settings: Record<string, unknown> | null | undefined, section?: string | number | null): unknown {
  if (!settings) return null;
  if (!section) return settings;
  let value: unknown = settings;
  for (const key of String(section).split('.')) {
    if (!isObject(value) || !(key in value)) return null;
    value = value[key];
  }
  return value;
}

/** The client's initialize params, completed for this folder and server. */
export function completeInitialize(params: RpcParams | null | undefined, { rootUri, folder, server, pid = process.pid }: { rootUri: string; folder: string; server: Pick<ServerDef, 'initializationOptions'>; pid?: number }): RpcParams {
  const p: RpcParams = { ...(params || {}) };
  p.processId = pid;
  p.rootUri = rootUri;
  p.rootPath = folder;
  p.workspaceFolders = [{ uri: rootUri, name: path.basename(folder) }];
  p.clientInfo = { name: 'Axiboard' };
  const caps = { ...(p.capabilities || {}) };
  caps.workspace = { ...(caps.workspace || {}), configuration: true, workspaceFolders: true };
  caps.window = { ...(caps.window || {}), workDoneProgress: true };
  if (caps.textDocument && caps.textDocument.diagnostic) {
    caps.textDocument = { ...caps.textDocument };
    delete caps.textDocument.diagnostic;
  }
  p.capabilities = caps;
  if (server.initializationOptions && p.initializationOptions === undefined) p.initializationOptions = server.initializationOptions;
  return p;
}

/** The server's requests that are answered with null: registrations, progress tokens and refreshes. */
const NOTHING_TO_SAY = new Set([
  'client/registerCapability',
  'client/unregisterCapability',
  'window/workDoneProgress/create',
  'window/showMessageRequest',
  'workspace/semanticTokens/refresh',
  'workspace/inlayHint/refresh',
  'workspace/codeLens/refresh',
  'workspace/diagnostic/refresh',
  'workspace/inlineValue/refresh',
  'workspace/foldingRange/refresh',
]);

/**
 * The answer to a server's request the manager gives itself, or undefined to
 * pass it to the client.
 */
export function answerServerRequest(message: RpcMessage, { server, rootUri, folder }: { server: Pick<ServerDef, 'settings'>; rootUri: string; folder: string }): unknown {
  const { method, params } = message;
  if (method === 'workspace/configuration') {
    return ((params && params.items) || []).map((item) => settingsSection(server.settings, item.section));
  }
  if (method === 'workspace/workspaceFolders') return [{ uri: rootUri, name: path.basename(folder) }];
  if (method === 'workspace/applyEdit') return { applied: false, failureReason: 'The editor does not apply edits a server sends on its own' };
  return method !== undefined && NOTHING_TO_SAY.has(method) ? null : undefined;
}
