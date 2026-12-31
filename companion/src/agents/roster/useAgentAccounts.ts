// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Claude accounts an agent can be given: all the computer knows, the only one too.

import { useQuery } from '@tanstack/react-query';

import { request, useCapability, useConnection } from '@/store/connection';
import type { ClaudeAccount } from '@axiboard/shared/remote/dto';

const NONE: ClaudeAccount[] = [];

export function useAgentAccounts(): ClaudeAccount[] {
  const online = useConnection((s) => s.status.state === 'online');
  const offered = useCapability('get-claude-accounts');
  const { data } = useQuery({ queryKey: ['claude-accounts'], queryFn: () => request('get-claude-accounts'), enabled: online && offered });
  return data?.accounts ?? NONE;
}
