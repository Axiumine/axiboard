// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether the user keeps the agents' words off the phones ("Agent's Words in the Phones' Alerts" in the settings): what
// quotes an agent asks here before it goes to a phone.
import { fieldsOf } from '../common/unknown-values';
import { getHandler } from './ipc-registry';

export async function agentWordsStayHere(): Promise<boolean> {
  return fieldsOf(await getHandler('get-setting')?.fn(null, 'global'))['agentTextPhone'] === false;
}
