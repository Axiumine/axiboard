// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The local models of this computer for a paired device: which there are, and to
// download one that is offered, stop that, and try the one that is chosen, as
// Settings › Voice does here. The choice is a setting (voiceModel). Where a model
// is on the disk is for this computer alone: a path may hold the user's name.
import type { LocalModelState, ModelTry } from '../common/ipc/local-model-api';
import { messageOf } from '../common/unknown-values';
import type { LocalModelsDto } from '../../shared/src/remote/dto-local-model';
import { emit } from './broadcast';
import { isOffered } from './local-model/catalog';
import type { ModelSetup } from './local-model/setup';
import { allow, allowEvent } from './remote-api';
import { isString } from './remote-checks';

/** Why it was not done, or null. */
interface Done {
  error: string | null;
}

const DONE: Done = { error: null };
const NOT_OFFERED = 'The computer does not offer this model.';
const ONE_AT_A_TIME = 'The computer is downloading another model. Wait for it, or cancel it.';
const NO_OLLAMA = 'Ollama does not answer on the computer.';

/** What a device is told: each thing by name, so that nothing new goes to it unseen. */
const forDevice = ({ isRunning, problem, models, download }: LocalModelState): LocalModelsDto => ({
  isRunning,
  problem,
  models: models.filter(({ isInstalled }) => isInstalled).map(({ name, bytes }) => ({ name, bytes })),
  all: models.map(({ name, bytes, about, isInstalled }) => ({ name, bytes, about, isInstalled })),
  download: download && { name: download.name, done: download.done, total: download.total },
});

/** Let the paired devices manage the models. What it gives back is called at each change of the state here. */
export function offerLocalModels(setup: Pick<ModelSetup, 'state' | 'download' | 'cancel' | 'tryIt'>, log: { error(...args: unknown[]): void }): (state: LocalModelState) => void {
  allow('get-local-model', [], { local: true, run: async (): Promise<LocalModelsDto> => forDevice(await setup.state()) });
  allow('download-local-model', [isString(200)], {
    local: true,
    run: async (_client: unknown, name: string): Promise<Done> => {
      if (!isOffered(name)) return { error: NOT_OFFERED };
      const { download, isRunning } = await setup.state();
      if (!isRunning) return { error: NO_OLLAMA };
      if (download) return download.name === name ? DONE : { error: ONE_AT_A_TIME };
      // It goes on without the device that asked for it. What stops it is in the state, for every device.
      setup.download(name).catch((err: unknown) => {
        log.error('[voice] Ollama:', messageOf(err));
      });
      return DONE;
    },
  });
  allow('cancel-local-model-download', [], {
    local: true,
    run: (): Done => {
      setup.cancel();
      return DONE;
    },
  });
  allow('try-local-model', [], { local: true, run: (): Promise<ModelTry> => setup.tryIt() });

  // How far a download is comes many times a second: a device that looks asks for it, and is told of its start and its end.
  let coming: string | null = null;
  return ({ download }) => {
    const now = download?.name ?? null;
    if (now === coming) return;
    coming = now;
    emit('local-models-changed');
  };
}

allowEvent('local-models-changed');
