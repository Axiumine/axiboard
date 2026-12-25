// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The local models of this computer for a paired phone, to read: which there
// are to choose from. The choice is a setting (voiceModel). A download and a
// try are for who sits here (ipc/local-model.ts).
import type { LocalModelsDto } from '../../shared/src/remote/dto-local-model';
import type { ModelSetup } from './local-model/setup';
import { allow } from './remote-api';

/** Let the paired devices read which models there are. */
export function offerLocalModels(setup: Pick<ModelSetup, 'state'>): void {
  allow('get-local-model', [], {
    local: true,
    run: async (): Promise<LocalModelsDto> => {
      const { isRunning, problem, models } = await setup.state();
      return { isRunning, problem, models: models.filter(({ isInstalled }) => isInstalled).map(({ name, bytes }) => ({ name, bytes })) };
    },
  });
}
