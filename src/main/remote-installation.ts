// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check of the installation, for a paired phone: the same parts and the same answers as in the settings of the computer
// (installation/ipc.ts), to read. The log stays on the computer. A computer without these methods has no such section on
// the phone, and a phone from before does not ask for them.
import { allow } from './remote-api';
import { isId } from './remote-factory-checks';

allow('get-installation-parts');
allow('check-installation-part', [isId]);
