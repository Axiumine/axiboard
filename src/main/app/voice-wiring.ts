// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice, put together with the app: each of its services is made here, so
// that main.ts has one call for all of them. What a service needs of main.ts is
// a field of VoiceDeps.
import fs from 'node:fs';
import os from 'node:os';
import type { WebContents } from 'electron';
import { sayByHand } from '../../common/shortcuts/say-by-hand';
import { voiceChoices, type VoiceChoices } from '../../common/voice-choices';
import { isInFront, type SeenWindow } from '../ipc/app-page';
import type { IpcMainLike } from '../ipc/handler-types';
import { registerVoice } from '../ipc/voice';
import { inTheWay } from '../listening/in-session';
import type { LocalModel } from '../local-model/service';
import type { PlanProposals } from '../manage/plan-proposals';
import { listFileNames } from '../quick-open';
import { offerVoice } from '../remote-voice';
import { coreMlProgram, preparedModelsOf } from '../speech/core-ml';
import { otherAppsOf } from '../speech/other-apps';
import { createSpeech, type Speech, type SpeechDeps } from '../speech/service';
import { AtOnce } from '../voice/at-once';
import { Finder } from '../voice/find';
import { Immediate } from '../voice/immediate';
import { Permissions } from '../voice/permissions';
import { SpokenControl } from '../voice/spoken-control';
import { VoiceChanges } from '../voice/voice-changes';
import type { VoiceControl } from '../voice/voice-control';
import { VOICE_ID } from '../voice/voice-id';
import { VoiceSessions, type VoiceLauncher } from '../voice/voice-sessions';
import { sayable } from '../voice/words';
import { AppCommands } from './app-commands';
import type { AppCommandsDeps } from './app-commands';
import { electronWindowOf } from './confirmation-wiring';
import { lastRequest, type LastRequest } from './last-request';
import { createListening, type Listening, type ListeningWiringDeps } from './listening-wiring';
import type { SessionControlWiring } from './session-control-wiring';
import { createPlans, createVoiceBoard, registerVoiceBoard, type ReasoningDeps, type VoiceBoardOfApp } from './voice-board-wiring';
import { createVoiceModel, placeInFront } from './voice-model-wiring';
import { createVoiceWindow, type VoiceWindowWiringDeps } from './voice-window-wiring';

export interface VoiceDeps extends AppCommandsDeps {
  ipcMain: AppCommandsDeps['ipcMain'] & Pick<IpcMainLike, 'handle' | 'on'>;
  sessionTools: Pick<SessionControlWiring, 'control' | 'host' | 'changeView' | 'delivery'>;
  launcher: VoiceLauncher;
  db: { DATA_DIR: string; listProjects(): { name: string }[] };
  windows: VoiceWindowWiringDeps['windows'];
  /** How a CLI is asked one question, and what the user allowed. */
  reasoning: ReasoningDeps;
  mainWindow: AppCommandsDeps['mainWindow'] & VoiceWindowWiringDeps['mainWindow'];
  /** The window a page is in. */
  windowOf?: (page: WebContents) => SeenWindow | null;
  /** Electron's. */
  net: { fetch: SpeechDeps['fetchImpl'] };
  utilityProcess: SpeechDeps['utilityProcess'];
  /** What the microphone needs of Electron, of the settings and of the sessions. */
  listening: Omit<ListeningWiringDeps, 'ipcMain' | 'speech' | 'log'>;
  log: { info(...args: unknown[]): void; error(...args: unknown[]): void };
}

export interface Voice {
  /** Runs a harmless command of the app, for the user. */
  commands: AppCommands;
  /** The model's tools, and the questions they ask. */
  control: VoiceControl;
  /** The local model that the user chose, for whoever asks it something. */
  model: LocalModel;
  /** The plan the user is asked to approve, and what carries it out. */
  plans: PlanProposals;
  /** The task being thought through, and what carries out the plan it became. */
  board: VoiceBoardOfApp;
  /** What the user says, before the model hears it. */
  spoken: SpokenControl;
  /** Where all that is said or typed comes in. */
  immediate: Immediate;
  /** The sessions of an approved step. */
  sessions: VoiceSessions;
  /** What the voice did, and the undo of the last thing. */
  changes: VoiceChanges;
  /** What the user lets it do with no question. */
  permissions: Permissions;
  /** Dictation: the engines to download, and a microphone to open. */
  speech: Speech;
  /** The computer's microphone: its shortcut, always listening and the sign that it is open. */
  listening: Listening;
  /** As the app quits, what the local model saw of the screen leaves the memory. */
  leaving: LastRequest;
}

/** Dictation and the microphone, as Settings › Voice has them. */
function createHearing({ db, net, utilityProcess, ipcMain, log, listening: hearing }: VoiceDeps): Pick<Voice, 'speech' | 'listening'> {
  const choices = (): VoiceChoices => voiceChoices(hearing.getSettings());
  const speech = createSpeech({
    dataDir: db.DATA_DIR, platform: process.platform, arch: process.arch, utilityProcess, fetchImpl: (url, init) => net.fetch(url, init),
    otherApps: otherAppsOf(process.platform, os.homedir()), coreMlProgram: coreMlProgram({ platform: process.platform, release: os.release(), resourcesPath: process.resourcesPath, exists: fs.existsSync }),
    preparedModels: preparedModelsOf(os.homedir()),
    projectNames: () => db.listProjects().map(({ name }) => sayable(name)),
    chosenEngine: () => choices().engine || null, language: () => choices().language || null, onChange: () => { listening.enginesChanged(); },
  });
  const listening = createListening({ ...hearing, ipcMain, speech, log });
  return { speech, listening };
}

/** The plan stops first: a step that went on would show the model another picture. */
const letGoAtLast = (plans: PlanProposals, model: LocalModel): LastRequest => lastRequest(() => {
  plans.stop();
  return model.forgetPictures();
});

export function createVoice(deps: VoiceDeps): Voice {
  const { sessionTools: { control: { shared }, host, changeView, delivery }, launcher, log, ipcMain, windowOf = electronWindowOf } = deps;
  const sources = { host, core: shared };
  const confirmations = () => host.app.confirmations();
  const { plans, followedBy } = createPlans();
  const permissions = new Permissions(() => voiceChoices(deps.listening.getSettings()).permissions);
  const mayUndo = (): boolean => permissions.may('undo_change', { by: 'hand', hasOthersText: false });
  const changes = new VoiceChanges({ log: () => host.app.changes(), confirmations, mayUndo, view: changeView });
  const sessions = new VoiceSessions({ host, core: shared, launcher, changes, plans });
  const clickOnly = (): void => {
    confirmations().clickOnly(VOICE_ID);
    plans.clickOnly();
  };
  const commands = new AppCommands(deps);
  const finder = new Finder({ projects: host.projects, plans: host.plans, isRunning: id => host.liveState(id)?.exited === false, fileNames: listFileNames });
  const atOnce = new AtOnce();
  const { model, control, thinking } = createVoiceModel({
    ipcMain, sources, finder, sessions, plans, commands, delivery, confirmations, clickOnly, atOnce, permissions, log, env: deps.listening.env,
    chosenModel: () => voiceChoices(deps.listening.getSettings()).model, putInSession: (id, text) => listening.putInSession(id, text),
    inTheWay: id => inTheWay({ session: deps.listening.sessionOf, inTerminal: deps.listening.inTerminal }, id),
  });
  const projectInFront = async () => (await placeInFront(sources)).projectId;
  const isPageInFront = (page: WebContents): boolean => isInFront(windowOf(page));
  const { getSettings, addSink, screen } = deps.listening;
  const board = createVoiceBoard(plans, {
    reasoning: deps.reasoning, sessions, model, commands, live: shared.live, confirmations, projectInFront, answers: () => thinking.answersForPlan(), heardBy: () => immediate.by, mayCarryOut: (content, heard) => permissions.mayCarryOut(content, heard), getSettings, addSink, log, record: (step, done) => { changes.onScreen(step, done); },
    listProjects: () => host.projects.listProjects(), send: (channel, ...args) => { host.app.screen.send(channel, ...args); },
  });
  followedBy(board);
  registerVoiceBoard(ipcMain, plans, board, isPageInFront);
  const byHand = (what: string): string => sayByHand(what, listening.shortcut(), deps.listening.platform === 'darwin');
  const spoken = new SpokenControl({ confirmations, plans, changes, byHand, projects: () => finder.projects().map(({ name }) => name), ...board });
  const immediate = new Immediate({
    spoken, commands, sessions, confirmations, log, finder, thinking, projectInFront, byHand, atOnce, permissions,
    changed: (turns) => { host.app.screen.send('voice-turns-changed', turns); },
    showWhatWaits: () => { window.show(); },
  });
  const window = createVoiceWindow({ windows: deps.windows, mainWindow: deps.mainWindow, screen, addSink, confirmations, immediate: () => immediate, board: board.board });
  registerVoice(ipcMain, immediate, { isPageInFront, openWindow: () => {
    window.open();
    void thinking.warm();
  } });
  const { speech, listening } = createHearing(deps);
  // What is said goes the same way as what is typed.
  listening.onCommand(({ text, startedAt, by }) => { void immediate.said(text, startedAt, by); });
  // While they speak, the model is read: never before they ask for something.
  listening.onChange(({ state: { mode, isCalled } }) => { if (mode === 'command' || isCalled) void thinking.warm(); });
  offerVoice({ board: board.board, plans, turns: () => immediate.turns(), onListening: watcher => listening.onChange(watcher), addSink });
  return { commands, control, immediate, model, board, spoken, plans, sessions, changes, permissions, speech, listening, leaving: letGoAtLast(plans, model) };
}
