// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired device asks about the code of a file, each only for a file of a project's folder: what a symbol is, its
// rename and what it is tied to (lsp/device-code.ts), how many use each symbol, its text formatted (lsp/device-format.ts), and,
// while the device shows the file, what its language server finds and suggests (lsp/device-live.ts): code-problems is
// sent to that device alone. There is no way to send a message of its own to a server.

import { allow } from './remote-api';
import { fields, isBool, isInt, isPath, isPlainObject, isRelative, isString, oneOf, optional, type Check } from './remote-checks';
import { createDeviceCode, targetOf, type CodeHost, type DeviceCodeDeps } from './lsp/device-code';
import { formatForDevice } from './lsp/device-format';
import { DeviceLiveFiles } from './lsp/device-live';
import type { CodeEdit, CodeFormatAnswer, CodeFormatAt, CodeRelation, CodeRenameAt, CodeSymbolAt } from '../../shared/src/remote/dto-code';

const MAX_TEXT = 2_000_000;
const isText =
  (max: number): Check =>
  (v) =>
    typeof v === 'string' && v.length <= max;
const isOffset = isInt(0, MAX_TEXT);
const isPosition = { line: isInt(0, 10_000_000), character: isInt(0, 1_000_000) };
const isVersion: Check = (v) => typeof v === 'string' && /^[0-9a-f]{40}$/.test(v);
const isToken: Check = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const isSymbol = { ...isPosition, word: optional(isText(200)), text: optional(isText(MAX_TEXT)) };
const isId = isString(64);
const isSpot = fields({ ...isPosition, trigger: optional(isText(1)) }, ['line', 'character']);
const isWhole = fields({ text: isText(MAX_TEXT) }, ['text']);
const isPart = fields({ from: isOffset, to: isOffset, insert: isText(MAX_TEXT), length: isOffset }, ['from', 'to', 'insert', 'length']);
const isEdit: Check = (v) => isPlainObject(v) && (isWhole(v) || isPart(v));

allow('get-code-symbol', [isPath, isRelative, fields(isSymbol, ['line', 'character'])], { local: true });
allow('rename-code-symbol', [isPath, isRelative, fields({ ...isPosition, name: isText(200), version: isVersion, token: optional(isToken), outside: optional(isBool) }, ['line', 'character', 'name', 'version'])], { local: true });
allow('find-code-places', [isPath, isRelative, fields({ ...isSymbol, relation: oneOf('implementations', 'type', 'supers') }, ['line', 'character', 'relation'])], { local: true });
allow('get-code-usage-counts', [isPath, isRelative], { local: true });
allow('format-code-file', [isPath, isRelative, fields({ text: isText(MAX_TEXT), range: optional(fields({ from: isOffset, to: isOffset }, ['from', 'to'])), insertSpaces: isBool, size: isInt(1, 16) }, ['text', 'insertSpaces', 'size'])], { local: true });
allow('open-code-file', [isPath, isRelative], { local: true });
allow('change-code-file', [isId, isEdit], { local: true });
allow('close-code-file', [isId], { local: true });
allow('get-code-completions', [isId, isSpot], { local: true });
allow('get-code-signature', [isId, isSpot], { local: true });

type Device = Parameters<DeviceLiveFiles['open']>[0];
type File = [root: string, relativePath: string];

export interface CodeMethodsDeps extends CodeHost, Pick<DeviceCodeDeps, 'roots' | 'onMoved'> {}

export function createCodeMethods(deps: CodeMethodsDeps) {
  const { sessions, formatter, roots } = deps;
  const live = new DeviceLiveFiles(deps);
  const codeOf = (device: Device) => createDeviceCode({ ...deps, lsp: sessions.of(device) });
  const format = async (device: Device, [root, relativePath]: File, at: CodeFormatAt): Promise<CodeFormatAnswer> => {
    const target = targetOf({ roots }, root, relativePath);
    return 'error' in target ? { ok: false, error: target.error } : formatForDevice({ formatter, lsp: sessions.of(device) }, target.file, at);
  };
  return {
    methods: {
      'get-code-symbol': (device: Device, ...[root, relativePath, at]: [...File, CodeSymbolAt]) => codeOf(device).symbolAt(root, relativePath, at),
      'rename-code-symbol': (device: Device, ...[root, relativePath, at]: [...File, CodeRenameAt]) => codeOf(device).rename(root, relativePath, at),
      'find-code-places': (device: Device, ...[root, relativePath, at]: [...File, CodeSymbolAt & { relation: CodeRelation }]) => codeOf(device).related(root, relativePath, at),
      'get-code-usage-counts': (device: Device, ...file: File) => codeOf(device).usageCounts(...file),
      'format-code-file': (device: Device, ...[root, relativePath, at]: [...File, CodeFormatAt]) => format(device, [root, relativePath], at),
      'open-code-file': (device: Device, ...file: File) => live.open(device, ...file),
      'change-code-file': (device: Device, id: string, edit: CodeEdit) => live.change(device, id, edit),
      'close-code-file': (device: Device, id: string) => live.close(device, id),
      'get-code-completions': (device: Device, id: string, at: Parameters<DeviceLiveFiles['completions']>[2]) => live.completions(device, id, at),
      'get-code-signature': (device: Device, id: string, at: Parameters<DeviceLiveFiles['signature']>[2]) => live.signature(device, id, at),
    },
    /** The device went: its language servers stop. */
    gone: (device: object): void => {
      live.gone(device);
      sessions.gone(device);
    },
  };
}
