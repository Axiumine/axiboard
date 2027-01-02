// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The part of the voice that thinks, put together with the app: the local
// model the user chose, the tools it may call and the way it is asked.

import { systemMachine } from '../factory/machine';
import type { IpcMainLike } from '../ipc/handler-types';
import { registerLocalModel } from '../ipc/local-model';
import { Ollama } from '../local-model/ollama';
import { LocalModel } from '../local-model/service';
import { ModelSetup } from '../local-model/setup';
import { offerLocalModels } from '../remote-local-model';
import { SYSTEM } from '../voice/model-words';
import { Thinking } from '../voice/thinking';
import { createVoiceTools, type VoiceToolsDeps } from '../voice/tools/all';
import { VoiceControl, type VoiceControlDeps } from '../voice/voice-control';
import type { VoiceSessions } from '../voice/voice-sessions';

export interface VoiceModelDeps extends Omit<VoiceToolsDeps, 'inFront'>, Omit<VoiceControlDeps, 'tools' | 'sessions'> {
  ipcMain: Pick<IpcMainLike, 'handle'>;
  sessions: VoiceSessions;
  /** The name of the model in Settings; '' for none. */
  chosenModel: () => string;
  /** What Ollama is told in its own way: where it answers. */
  env: Readonly<Record<string, string | undefined>>;
}

/** The project whose page the user is on, or the one of the session in front of them, and that session. */
export async function placeInFront({ core, host }: VoiceToolsDeps['sources']): Promise<{ projectId: string | null; sessionId: string | null }> {
  const place = await host.app.place();
  const sessionId = place?.sessionId ?? null;
  if (sessionId === null) return { projectId: place?.projectId ?? null, sessionId };
  return { projectId: core.placeOf(sessionId, host.db.getCachedSessionInfo(sessionId)?.projectPath).project?.id ?? null, sessionId };
}

export function createVoiceModel(deps: VoiceModelDeps): { model: LocalModel; control: VoiceControl; thinking: Thinking; setup: ModelSetup } {
  const {
    chosenModel,
    env,
    log,
    ipcMain,
    sources: { host },
  } = deps;
  const ollama = new Ollama({ address: () => env.OLLAMA_HOST });
  const model = new LocalModel({
    ollama,
    chosen: chosenModel,
    freeMb: () => systemMachine().freeMb,
    now: () => Date.now(),
    log,
  });
  const control = new VoiceControl({ ...deps, tools: createVoiceTools({ ...deps, inFront: () => placeInFront(deps.sources) }) });
  const setup = new ModelSetup({
    ollama,
    chosen: chosenModel,
    now: () => Date.now(),
    log,
    changed: (state) => {
      host.app.screen.send('local-model-changed', state);
      tellDevices(state);
    },
    understand: (said) =>
      model.step(
        {
          messages: [
            { role: 'system', content: SYSTEM },
            { role: 'user', content: said },
          ],
          tools: control.tools(),
        },
        new AbortController().signal,
      ),
  });
  registerLocalModel(ipcMain, setup);
  const tellDevices = offerLocalModels(setup, log);
  return { model, control, thinking: new Thinking({ model, control, now: () => Date.now(), log }), setup };
}
