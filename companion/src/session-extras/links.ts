// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which sessions continue another one, as the computer keeps it ("Continue in…").
import { useQuery } from '@tanstack/react-query';

import { request, useCapability, useConnection } from '@/store/connection';
import type { SessionLinksDto } from '@axiboard/shared/remote/dto-session-extras';

const NONE: SessionLinksDto = {};

/** Read while `wanted`; none from a computer too old to say. */
export function useSessionLinks(wanted: boolean): SessionLinksDto {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('get-handoffs');
  return useQuery({ queryKey: ['handoffs'], queryFn: () => request('get-handoffs'), enabled: online && supported && wanted }).data ?? NONE;
}
