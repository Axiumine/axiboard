// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Send, for a paired phone (sent-center.ts): whom it can send to, its files a
// piece at a time, the send itself, and the files of what was sent to it. It
// hears 'notification-sent' when there is something for it, and no other does
// (remote-server.ts, sendTo).

import type { FileChunk, SentUploadAnswer } from '../../shared/src/remote/dto-files';
import { MAX_SENT_FILES, MAX_SENT_TEXT } from '../../shared/src/send-model';
import type { SendAnswer, SendTarget } from '../../shared/src/send-model';
import { UPLOAD_ID } from './file-pieces';
import { allow, allowEvent } from './remote-api';
import type { RemoteDevice } from './remote-auth';
import type { Outgoing, SentCenter } from './sent-center';
import type { SentFiles, SentPiece } from './sent-files';

const MAX_ID = 200;
const MAX_NAME = 255;
/** More devices than anyone pairs. */
const MAX_DEVICES = 200;
/** What a piece may hold: the desktop's frames stop at 16 MB. */
const MAX_PIECE_BASE64 = Math.ceil((8 * 1024 * 1024) / 3) * 4;

type Fields = Record<string, unknown>;

const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const isId = (v: unknown): boolean => isText(v, MAX_ID);
const isName = (v: unknown): boolean => isText(v, MAX_NAME);
const isCount = (v: unknown): boolean => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isArray = (v: unknown): v is unknown[] => Array.isArray(v);
const isList = (v: unknown, max: number): boolean => isArray(v) && v.length <= max && v.every(isId);
const isNone = (v: unknown): boolean => v === undefined || v === null;
const isFlag = (v: unknown): boolean => isNone(v) || typeof v === 'boolean';
const isBytes = (v: unknown): boolean => isNone(v) || (isText(v, MAX_PIECE_BASE64) && /^[A-Za-z0-9+/]*={0,2}$/.test(v));

const PIECE = new Map<string, (v: unknown) => boolean>([
  ['upload', (v) => typeof v === 'string' && UPLOAD_ID.test(v)],
  ['offset', isCount],
  ['size', (v) => isNone(v) || isCount(v)],
  ['base64', isBytes],
  ['last', isFlag],
  ['abort', isFlag],
]);

const isObject = (v: unknown): v is Fields => typeof v === 'object' && v !== null;
const isPiece = (v: unknown): boolean => isObject(v) && 'upload' in v && 'offset' in v && Object.entries(v).every(([key, value]) => PIECE.get(key)?.(value));
const isOutgoing = (v: unknown): boolean => isObject(v) && Object.keys(v).length === 3 && (v['to'] === 'all' || isList(v['to'], MAX_DEVICES)) && isText(v['text'], MAX_SENT_TEXT) && isList(v['files'], MAX_SENT_FILES);

allow('get-send-targets', [], { local: true });
allow('upload-sent-file-chunk', [isName, isPiece], { local: true });
allow('send-notification', [isOutgoing], { local: true });
allow('read-sent-file-chunk', [isId, isCount], { local: true });
allowEvent('notification-sent');

interface Caller {
  device: RemoteDevice;
}

export interface PhoneSentDeps {
  sent: Pick<SentCenter, 'targets' | 'send'>;
  files: Pick<SentFiles, 'take' | 'read'>;
}

/** The methods as a phone calls them, by name. */
export function phoneSent({ sent, files }: PhoneSentDeps) {
  return {
    'get-send-targets': ({ device }: Caller): SendTarget[] => sent.targets(device.id),
    'upload-sent-file-chunk': ({ device }: Caller, name: string, piece: SentPiece): SentUploadAnswer => files.take(device.id, name, piece),
    'send-notification': ({ device }: Caller, outgoing: Outgoing): SendAnswer => sent.send(device.id, outgoing),
    'read-sent-file-chunk': ({ device }: Caller, id: string, offset: number): FileChunk => files.read(id, device.id, offset),
  };
}
