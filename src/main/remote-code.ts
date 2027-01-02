// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired device asks about the code of a file (lsp/device-code.ts): get-code-symbol and
// rename-code-symbol, both only for a file of a project's folder.

import { allow } from './remote-api';
import { fields, isBool, isInt, isPath, isRelative, optional, type Check } from './remote-checks';
import { createDeviceCode, type DeviceCodeDeps } from './lsp/device-code';
import type { CodeRenameAt, CodeSymbolAt } from '../../shared/src/remote/dto-code';

const isText =
  (max: number): Check =>
  (v) =>
    typeof v === 'string' && v.length <= max;
const isPosition = { line: isInt(0, 10_000_000), character: isInt(0, 1_000_000) };
const isVersion: Check = (v) => typeof v === 'string' && /^[0-9a-f]{40}$/.test(v);
const isToken: Check = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);

allow('get-code-symbol', [isPath, isRelative, fields({ ...isPosition, word: optional(isText(200)), text: optional(isText(2_000_000)) }, ['line', 'character'])], { local: true });
allow('rename-code-symbol', [isPath, isRelative, fields({ ...isPosition, name: isText(200), version: isVersion, token: optional(isToken), outside: optional(isBool) }, ['line', 'character', 'name', 'version'])], { local: true });

export function createCodeMethods(deps: DeviceCodeDeps) {
  const code = createDeviceCode(deps);
  return {
    'get-code-symbol': (_client: unknown, root: string, relativePath: string, at: CodeSymbolAt) => code.symbolAt(root, relativePath, at),
    'rename-code-symbol': (_client: unknown, root: string, relativePath: string, at: CodeRenameAt) => code.rename(root, relativePath, at),
  };
}
