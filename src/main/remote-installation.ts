// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check of the installation, for a paired phone: the same parts and the same answers as in the settings of the computer
// (installation/ipc.ts), to read, and the log of the app, a piece at a time (installation/log-piece.ts). A computer without
// these methods has no such section on the phone, and a phone from before does not ask for them.
import { readLogPiece } from './installation/log-piece';
import { allow } from './remote-api';
import { isInt, optional } from './remote-checks';
import { isId } from './remote-factory-checks';

allow('get-installation-parts');
allow('check-installation-part', [isId]);

/** Let the paired devices read the log: `file` says where it is. */
export function offerLog(file: () => string): void {
  allow('read-computer-log', [optional(isInt(0, Number.MAX_SAFE_INTEGER))], {
    local: true,
    run: (_client: unknown, before?: number | null) => readLogPiece(file(), before ?? undefined),
  });
}
