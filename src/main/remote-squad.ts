// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "New squad…" for a paired device: the presets the computer's dialog offers, and the window's own handler that
// starts one (app/squad-start.ts). Its sessions start as every session a device starts: unattended.

import * as SquadPresetsModule from '../common/squad-presets';
import { fieldsOf } from '../common/unknown-values';
import { allow } from './remote-api';
import { fields, isPlainObject, isString, optional, type Check } from './remote-checks';

type Presets = { SQUAD_CLIS: string[]; SQUAD_PRESETS: Record<string, { name: string; cli: string }[]> };

/** common/squad-presets.ts is a UMD module: its module.exports is the default export, here and in the built app. */
const presets = (): Presets => {
  const module: { default?: unknown } = SquadPresetsModule;
  return fieldsOf(module.default) as unknown as Presets;
};

const isId = isString(200);
/** A CLI chosen for a member, by the member's name; which CLIs a squad takes is checked as it is planned. */
const isClis: Check = v => isPlainObject(v) && Object.keys(v).length <= 20 && Object.values(v).every(isString(50));
const isRequest = fields({ projectId: isId, trackId: optional(isId), presetId: isString(50), goal: isString(20_000), clis: isClis }, ['projectId', 'presetId', 'goal', 'clis']);

allow('get-squad-presets', [], { run: () => ({ presets: presets().SQUAD_PRESETS, clis: presets().SQUAD_CLIS }) });
allow('start-squad', [isRequest]);
