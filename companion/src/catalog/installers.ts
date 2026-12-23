// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { act } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { useCapability, useConnection } from '@/store/connection';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import type { DeviceInstallers, DeviceSkillUsage } from '@axiboard/shared/remote/dto-installers';

// The computer's installers and the use of the skills (remote-installers.ts). An older Axiboard offers neither.

export function useInstallersSupported(): boolean {
  return useCapability('get-installers');
}

export function useInstallers() {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useInstallersSupported();
  return useQuery({ queryKey: ['installers'], queryFn: () => act<DeviceInstallers>('get-installers', []), enabled: online && supported });
}

/** A change to the installers, then the list read again. */
export async function installerAction(method: RemoteMethod, params: unknown[]): Promise<void> {
  try {
    await act(method, params);
  } finally {
    await queryClient.invalidateQueries({ queryKey: ['installers'] });
  }
}

/** The use of the session's own skills and commands; null when the computer keeps none or has it turned off. */
export function useSkillUsage(sessionId: string, runtime: string, enabled: boolean): DeviceSkillUsage | null {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('get-skill-usage');
  const query = useQuery({
    queryKey: ['skill-usage', sessionId, runtime],
    queryFn: () => act<DeviceSkillUsage | null>('get-skill-usage', [sessionId, runtime]),
    enabled: online && supported && enabled && !!sessionId,
  });
  return query.data ?? null;
}
