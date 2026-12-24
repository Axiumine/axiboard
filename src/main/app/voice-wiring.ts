// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice, put together with the app: each of its services is made here, so
// that main.ts has one call for all of them. What a service needs of main.ts is
// a field of VoiceDeps.
import type { IpcMainLike } from '../ipc/handler-types';
import { registerVoice } from '../ipc/voice';
import { PlanProposals } from '../manage/plan-proposals';
import { listFileNames } from '../quick-open';
import { createSpeech, type Speech, type SpeechDeps } from '../speech/service';
import { Finder } from '../voice/find';
import { Immediate } from '../voice/immediate';
import { SpokenControl } from '../voice/spoken-control';
import { VoiceChanges } from '../voice/voice-changes';
import { VoiceControl } from '../voice/voice-control';
import { VOICE_ID } from '../voice/voice-id';
import { VoiceSessions, type VoiceLauncher } from '../voice/voice-sessions';
import { sayable } from '../voice/words';
import { AppCommands } from './app-commands';
import type { AppCommandsDeps } from './app-commands';
import type { SessionControlWiring } from './session-control-wiring';

export interface VoiceDeps extends AppCommandsDeps {
  ipcMain: AppCommandsDeps['ipcMain'] & Pick<IpcMainLike, 'handle'>;
  sessionTools: Pick<SessionControlWiring, 'control' | 'host' | 'changeView'>;
  launcher: VoiceLauncher;
  db: { DATA_DIR: string; listProjects(): { name: string }[] };
  /** Electron's. */
  net: { fetch: SpeechDeps['fetchImpl'] };
  utilityProcess: SpeechDeps['utilityProcess'];
  log: { info(...args: unknown[]): void; error(...args: unknown[]): void };
}

export interface Voice {
  /** Runs a harmless command of the app, for the user. */
  commands: AppCommands;
  /** The model's tools, and the questions they ask. */
  control: VoiceControl;
  /** The plan the user is asked to approve, and what carries it out. */
  plans: PlanProposals;
  /** What the user says, before the model hears it. */
  spoken: SpokenControl;
  /** Where all that is said or typed comes in. */
  immediate: Immediate;
  /** The sessions of an approved step. */
  sessions: VoiceSessions;
  /** What the voice did, and the undo of the last thing. */
  changes: VoiceChanges;
  /** Dictation: the engines to download, and a microphone to open. */
  speech: Speech;
}

/** The project whose page the user is on, or the one of the session in front of them. */
async function projectInFront({ control: { shared }, host }: VoiceDeps['sessionTools']): Promise<string | null> {
  const place = await host.app.place();
  if (!place?.sessionId) return place?.projectId ?? null;
  return shared.placeOf(place.sessionId, host.db.getCachedSessionInfo(place.sessionId)?.projectPath).project?.id ?? null;
}

export function createVoice(deps: VoiceDeps): Voice {
  const { sessionTools: { control: { shared }, host, changeView }, launcher, log, db, net, utilityProcess, ipcMain } = deps;
  const confirmations = () => host.app.confirmations();
  const plans = new PlanProposals({ changed: () => {} });
  const changes = new VoiceChanges({ log: () => host.app.changes(), view: changeView });
  const sessions = new VoiceSessions({ host, core: shared, launcher, changes, plans });
  const clickOnly = (): void => {
    confirmations().clickOnly(VOICE_ID);
    plans.clickOnly();
  };
  const commands = new AppCommands(deps);
  const spoken = new SpokenControl({ confirmations, plans, changes });
  const immediate = new Immediate({
    spoken, commands, sessions, confirmations, log,
    finder: new Finder({ projects: host.projects, plans: host.plans, isRunning: id => host.liveState(id)?.exited === false, fileNames: listFileNames }),
    projectInFront: () => projectInFront(deps.sessionTools),
    changed: (turns) => { host.app.screen.send('voice-turns-changed', turns); },
  });
  registerVoice(ipcMain, immediate);
  return {
    commands, spoken, immediate,
    control: new VoiceControl({ confirmations, clickOnly, sessions, plans, log }),
    plans, sessions, changes,
    // The engine that is best on this computer, in any language, until the settings have a choice.
    speech: createSpeech({
      dataDir: db.DATA_DIR, platform: process.platform, arch: process.arch, utilityProcess, fetchImpl: (url, init) => net.fetch(url, init),
      projectNames: () => db.listProjects().map(({ name }) => sayable(name)), chosenEngine: () => null, language: () => null, onChange: () => {},
    }),
  };
}
