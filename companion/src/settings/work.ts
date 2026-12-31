// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { cliChoices, withLocalModels, type CliChoices } from '@axiboard/shared/cli-choices';
import { act } from '@/projects/queries';
import { useCapability, useConnection } from '@/store/connection';
import { useLocalModels } from './local-model';
import type { GlobalSettingsInfo } from './types';

// CLIs & sessions › Who does the work: the models and the efforts to pick from, the
// computer's own lists (cli-choices.ts). Any other name can still be written.
// What each field offers of them is in the shared settings-work-names.ts.

type CodexModels = Parameters<typeof cliChoices>[1];

/** The CLIs of the computer, and its local models, with what can be chosen for each. Without a list, a model can still be written. */
export function useCliChoices(info: GlobalSettingsInfo | undefined): CliChoices[] {
  const online = useConnection((s) => s.status.state === 'online');
  const isKnown = useCapability('get-codex-models');
  const { data } = useQuery({ queryKey: ['codex-models'], queryFn: () => act<CodexModels>('get-codex-models', []), enabled: online && isKnown && !!info, staleTime: 5 * 60_000 });
  const local = useLocalModels(!!info);
  if (!info) return [];
  const off = info.values.disabledHarnesses;
  const clis = cliChoices(
    info.options.harnesses.map(({ id }) => ({ id, enabled: !off.includes(id) })),
    Array.isArray(data) ? data : [],
  );
  return withLocalModels(
    clis,
    (local.data?.models ?? []).map(({ name }) => name),
  );
}
