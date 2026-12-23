// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's Overview for a paired phone: reading its layout, saving it (null for the common one) and going back to the
// common one. The Overview's own handlers answer (overview/ipc.ts), which check the project and the layout; this file
// checks the shape of each parameter first. Phones hear 'overview-layout-changed' with the project's id, or null for
// the common layout, and read it again.
import { COLUMNS, MAX_ITEMS, MAX_ROWS } from '../../shared/src/overview/layout';
import { allow, allowEvent } from './remote-api';
import { arrayOf, fields, isInt, isString, oneOf, type Check } from './remote-checks';

const isId = isString(200);
const isProjectOrCommon: Check = v => v === null || isId(v);
const isPlaced = fields({
  id: isId, x: isInt(0, COLUMNS - 1), y: isInt(0, MAX_ROWS), w: isInt(1, COLUMNS), h: isInt(1, MAX_ROWS),
}, ['id', 'x', 'y', 'w', 'h']);
const isLayout = fields({ version: oneOf(1), items: arrayOf(isPlaced, MAX_ITEMS) }, ['version', 'items']);

allow('get-overview-layout', [isId]);
allow('save-overview-layout', [isProjectOrCommon, isLayout, isInt(0, Number.MAX_SAFE_INTEGER)]);
allow('reset-overview-layout', [isId]);
allowEvent('overview-layout-changed');
