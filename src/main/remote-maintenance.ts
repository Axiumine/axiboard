// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The room the database takes, for a paired phone: how much, compacting it, what
// a project has in it, and deleting its past up to a day. The settings' own
// handlers answer (maintenance/ipc.ts), after every field is checked here. A
// phone can already remove a whole project, so this gives it nothing new. Phones
// hear 'database-changed', with nothing in it.
import { OLD_PARTS } from '../../shared/src/old-data';
import { allow, allowEvent } from './remote-api';
import { arrayOf, oneOf, optional } from './remote-checks';
import { isId } from './remote-factory-checks';

const isDay = (value: unknown): boolean => typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value);

allow('get-database-space');
allow('compact-database');
allow('get-project-data', [isId, optional(isDay)]);
allow('delete-old-project-data', [isId, isDay, arrayOf(oneOf(...OLD_PARTS), OLD_PARTS.length)]);
allowEvent('database-changed');
