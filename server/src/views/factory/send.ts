// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Factory view asks of the factory; a refusal is thrown in the engine's own words.
import type { FactoryRemoteAction } from '@axiboard/shared/remote/dto-factory';
import { accepted } from '../../ui/attempt';
import type { Link } from '../../link/link';

export async function send(link: Link, projectId: string, action: FactoryRemoteAction) {
  return accepted(await link.request('factory-action', projectId, action));
}
